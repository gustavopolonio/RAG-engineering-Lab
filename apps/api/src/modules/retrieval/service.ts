import { createHash } from "node:crypto";
import type OpenAI from "openai";
import { embeddingSettings } from "../../ai/embeddings.ts";
import type { Database, QueryDatabase } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { findKnowledgeBase } from "../knowledge-bases/queries.ts";
import { readKnowledgeBaseId } from "../knowledge-bases/validation.ts";
import { readProjectId } from "../projects/validation.ts";
import type { Retriever } from "./contracts.ts";
import { embedQuery } from "./embedding.ts";
import {
  findIndexByFingerprint,
  findProjectIndex,
  indexChunkScope,
  insertIndexVersion,
  selectPublishableRuns,
} from "./index.queries.ts";
import { rankStoredChunks } from "./queries.ts";
import { readIndexRunIds, readIndexVersionId, validateRankingOptions } from "./validation.ts";

type IndexPublication = {
  projectId: string;
  knowledgeBaseId: string;
  ingestionRunIds: readonly string[];
};

export async function publishIndexVersion(db: Database, input: IndexPublication) {
  const projectId = readProjectId(input.projectId);
  const knowledgeBaseId = readKnowledgeBaseId(input.knowledgeBaseId);
  const runIds = readIndexRunIds(input.ingestionRunIds);
  const { model: embeddingModel, dimensions } = embeddingSettings;

  return db.transaction(async (tx) => {
    // Serialize repeat publication and document deletion within this knowledge base.
    if (!(await findKnowledgeBase(tx, projectId, knowledgeBaseId, "update"))) {
      throw new ApiError(404, "KNOWLEDGE_BASE_NOT_FOUND", "Knowledge base not found.");
    }
    const runs = await selectPublishableRuns(tx, knowledgeBaseId, runIds);
    if (
      runs.length !== runIds.length ||
      runs.some((run) => run.embeddingModel !== embeddingModel)
    ) {
      throw new ApiError(
        409,
        "INDEX_MEMBERS_UNAVAILABLE",
        "Select ready runs from this knowledge base with a supported embedding model.",
      );
    }
    if (new Set(runs.map(({ documentId }) => documentId)).size !== runs.length) {
      throw new ApiError(400, "INVALID_INDEX_MEMBERS", "Select one ingestion run per document.");
    }

    // A retry can have a new run ID while referencing the same stored chunk set.
    const chunkSets = runs.map(
      ({ documentVersionId, processingVersion, sizeTokens, overlapTokens }) => [
        documentVersionId,
        processingVersion,
        sizeTokens,
        overlapTokens,
      ],
    );
    const fingerprint = createHash("sha256")
      .update(JSON.stringify([embeddingModel, dimensions, chunkSets]))
      .digest("hex");
    const existing = await findIndexByFingerprint(tx, knowledgeBaseId, fingerprint);
    if (existing) return { ...existing, reused: true };
    const saved = await insertIndexVersion(
      tx,
      { knowledgeBaseId, embeddingModel, dimensions, fingerprint },
      runIds,
    );
    return { ...saved, reused: false };
  });
}

function indexNotFound() {
  return new ApiError(404, "INDEX_VERSION_NOT_FOUND", "Index version not found.");
}

async function requireSearchableIndex(
  db: QueryDatabase,
  projectId: string,
  indexVersionId: string,
) {
  const index = await findProjectIndex(db, projectId, indexVersionId);
  if (!index) throw indexNotFound();
  if (index.unavailable) {
    throw new ApiError(
      409,
      "INDEX_VERSION_UNAVAILABLE",
      "A source in this index was deleted. Publish a new index version.",
    );
  }
  if (
    index.embeddingModel !== embeddingSettings.model ||
    index.dimensions !== embeddingSettings.dimensions
  ) {
    throw new ApiError(
      409,
      "INDEX_EMBEDDING_UNSUPPORTED",
      "This index uses unsupported embedding settings.",
    );
  }
  return index;
}

export function createRetriever(db: Database, client?: OpenAI): Retriever {
  return {
    async retrieve({ projectId: project, indexVersionId: version, query, topK, minSimilarity }) {
      const projectId = readProjectId(project);
      const indexVersionId = readIndexVersionId(version);
      validateRankingOptions(topK, minSimilarity);
      const index = await requireSearchableIndex(db, projectId, indexVersionId);
      const embedding = await embedQuery(query, client);

      return db.transaction(async (tx) => {
        // Recheck after the provider call and keep deletion from changing membership during ranking.
        if (!(await findKnowledgeBase(tx, projectId, index.knowledgeBaseId, "key share"))) {
          throw indexNotFound();
        }
        await requireSearchableIndex(tx, projectId, indexVersionId);
        const matches = await rankStoredChunks(
          tx,
          embedding,
          indexChunkScope(tx, index.id),
          topK,
          minSimilarity,
        );
        return { indexVersionId: index.id, matches };
      });
    },
  };
}
