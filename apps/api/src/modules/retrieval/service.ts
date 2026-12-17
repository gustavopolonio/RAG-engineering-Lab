import { createHash } from "node:crypto";
import type OpenAI from "openai";
import { embeddingSettings, supportedEmbeddingModel } from "../../ai/embeddings.ts";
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
  selectKnowledgeBaseIndexMembers,
  selectPublishableRuns,
} from "./index.queries.ts";
import { rankStoredChunks } from "./queries.ts";
import { readIndexRunIds, readIndexVersionId, validateRankingOptions } from "./validation.ts";

type IndexPublication = {
  projectId: string;
  knowledgeBaseId: string;
  ingestionRunIds: readonly string[];
};

type KnowledgeBaseScope = Pick<IndexPublication, "projectId" | "knowledgeBaseId">;

async function requireIndexKnowledgeBase(
  db: QueryDatabase,
  scope: KnowledgeBaseScope,
  lock?: "update",
) {
  const projectId = readProjectId(scope.projectId);
  const knowledgeBaseId = readKnowledgeBaseId(scope.knowledgeBaseId);
  if (!(await findKnowledgeBase(db, projectId, knowledgeBaseId, lock))) {
    throw new ApiError(404, "KNOWLEDGE_BASE_NOT_FOUND", "Knowledge base not found.");
  }
  return knowledgeBaseId;
}

export async function listIndexVersions(db: Database, scope: KnowledgeBaseScope) {
  const knowledgeBaseId = await requireIndexKnowledgeBase(db, scope);
  const rows = await selectKnowledgeBaseIndexMembers(db, knowledgeBaseId);
  type Row = (typeof rows)[number];
  const indexes = new Map<
    string,
    Row["index"] & { unavailable: boolean; members: Row["member"][] }
  >();
  for (const { index, member, deletedAt } of rows) {
    let summary = indexes.get(index.indexVersionId);
    if (!summary) {
      summary = { ...index, unavailable: false, members: [] };
      indexes.set(index.indexVersionId, summary);
    }
    summary.members.push(member);
    summary.unavailable ||= deletedAt !== null;
  }
  return [...indexes.values()];
}

export async function listIndexCandidates(db: Database, scope: KnowledgeBaseScope) {
  const knowledgeBaseId = await requireIndexKnowledgeBase(db, scope);
  const runs = await selectPublishableRuns(db, knowledgeBaseId);
  return runs
    .filter(({ embeddingModel }) => supportedEmbeddingModel.safeParse(embeddingModel).success)
    .map(
      ({
        id,
        documentId,
        filename,
        version,
        embeddingModel,
        sizeTokens,
        overlapTokens,
        startedAt,
      }) => ({
        ingestionRunId: id,
        documentId,
        filename,
        version,
        embeddingModel,
        sizeTokens,
        overlapTokens,
        startedAt,
      }),
    );
}

export async function publishIndexVersion(db: Database, input: IndexPublication) {
  const runIds = readIndexRunIds(input.ingestionRunIds);
  const { dimensions } = embeddingSettings;

  return db.transaction(async (tx) => {
    // Serialize repeat publication and document deletion within this knowledge base.
    const knowledgeBaseId = await requireIndexKnowledgeBase(tx, input, "update");
    const runs = await selectPublishableRuns(tx, knowledgeBaseId, runIds);
    const model = supportedEmbeddingModel.safeParse(runs[0]?.embeddingModel);
    if (runs.length !== runIds.length || !model.success) {
      throw new ApiError(
        409,
        "INDEX_MEMBERS_UNAVAILABLE",
        "Select ready runs from this knowledge base with a supported embedding model.",
      );
    }
    if (new Set(runs.map(({ documentId }) => documentId)).size !== runs.length) {
      throw new ApiError(400, "INVALID_INDEX_MEMBERS", "Select one ingestion run per document.");
    }
    const embeddingModel = model.data;
    if (runs.some((run) => run.embeddingModel !== embeddingModel)) {
      throw new ApiError(
        409,
        "INDEX_EMBEDDING_MISMATCH",
        "Select ingestion runs that all use the same embedding model.",
      );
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

export async function requireSearchableIndex(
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
  const model = supportedEmbeddingModel.safeParse(index.embeddingModel);
  if (!model.success || index.dimensions !== embeddingSettings.dimensions) {
    throw new ApiError(
      409,
      "INDEX_EMBEDDING_UNSUPPORTED",
      "This index uses unsupported embedding settings.",
    );
  }
  return { ...index, embedding: { model: model.data, dimensions: index.dimensions } };
}

export function createRetriever(db: Database, client?: OpenAI): Retriever {
  return {
    async retrieve(
      { projectId: project, indexVersionId: version, query, topK, minSimilarity },
      recordEmbedding,
    ) {
      const projectId = readProjectId(project);
      const indexVersionId = readIndexVersionId(version);
      validateRankingOptions(topK, minSimilarity);
      const index = await requireSearchableIndex(db, projectId, indexVersionId);
      const embedding = await embedQuery(query, client, index.embedding, recordEmbedding);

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
