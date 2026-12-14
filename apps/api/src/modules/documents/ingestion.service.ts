import type OpenAI from "openai";
import {
  embeddingSettings,
  maxEmbeddingInputTokens,
  type EmbeddingModel,
} from "../../ai/embeddings.ts";
import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import {
  chunkDocumentText,
  defaultChunkingOptions,
  validateChunkingOptions,
  type ChunkingOptions,
} from "./chunking.ts";
import { embedDocumentChunks, maxDocumentChunks } from "./embeddings.ts";
import { publishDocumentChange } from "./events.ts";
import {
  completeIngestionRun,
  countStoredChunks,
  failIngestionRun,
  findIngestionRun,
  insertEmbeddedChunks,
  insertIngestionRun,
  interruptExpiredIngestionRuns,
  selectRecentIngestionRuns,
  updateIngestionRunStage,
} from "./ingestion.queries.ts";
import { pdfMediaType } from "./pdf.ts";
import { findActiveDocumentVersion } from "./queries.ts";
import { chunkDocumentVersion, readNormalizedDocument } from "./service.ts";
import {
  readDocumentScope,
  readDocumentVersionId,
  readIngestionOptions,
  type DocumentScope,
} from "./validation.ts";

type DocumentEmbeddingOptions = {
  chunking?: ChunkingOptions;
  embeddingModel?: EmbeddingModel;
  client?: OpenAI;
};

export async function embedDocumentVersion(
  db: Database,
  storageDirectory: string,
  projectId: string,
  knowledgeBaseId: string,
  documentVersionId: string,
  { chunking, client, embeddingModel }: DocumentEmbeddingOptions = {},
) {
  const document = await chunkDocumentVersion(
    db,
    storageDirectory,
    projectId,
    knowledgeBaseId,
    documentVersionId,
    chunking,
  );
  if (!document) {
    return undefined;
  }
  return embedDocumentChunks(document.documentVersionId, document.chunks, client, embeddingModel);
}

// Bump this when extraction, normalization, tokenization, or windowing changes.
const textProcessingVersion = "utf8-lf-cl100k-fixed-v1";
const pdfProcessingVersion = "pdfjs-lf-cl100k-fixed-v1";
const maxActiveIngestionRequests = 2;

async function updateIngestionStage(db: Database, runId: string, stage: "embedding" | "storing") {
  if (!(await updateIngestionRunStage(db, runId, stage))) {
    throw new Error("Ingestion run deadline elapsed.");
  }
}

function documentVersionNotFound() {
  return new ApiError(404, "DOCUMENT_VERSION_NOT_FOUND", "Document version not found.");
}

export async function listDocumentIngestionRuns(
  db: Database,
  scope: DocumentScope & { documentVersionId: string },
) {
  const { projectId, knowledgeBaseId } = readDocumentScope(scope);
  const documentVersionId = readDocumentVersionId(scope.documentVersionId);
  if (!(await findActiveDocumentVersion(db, projectId, knowledgeBaseId, documentVersionId))) {
    throw documentVersionNotFound();
  }
  await interruptExpiredIngestionRuns(db, documentVersionId);
  return { uploadStatus: "uploaded", runs: await selectRecentIngestionRuns(db, documentVersionId) };
}

export function createDocumentIngestionService(
  db: Database,
  storageDirectory: string,
  client?: OpenAI,
) {
  let activeRequests = 0;

  return async function startDocumentIngestion(
    scope: DocumentScope & { documentVersionId: string },
    body: unknown,
    isJson: boolean,
  ) {
    const { projectId, knowledgeBaseId } = readDocumentScope(scope);
    const documentVersionId = readDocumentVersionId(scope.documentVersionId);
    if (!isJson) {
      throw new ApiError(415, "INVALID_INGESTION_CONTENT_TYPE", "Send application/json.");
    }
    const options = readIngestionOptions(body);
    if (activeRequests >= maxActiveIngestionRequests) {
      throw new ApiError(429, "INGESTION_BUSY", "Ingestion capacity is full. Try again shortly.");
    }

    activeRequests++;
    try {
      const result = await runDocumentIngestion(
        db,
        storageDirectory,
        projectId,
        knowledgeBaseId,
        documentVersionId,
        { ...options, client },
      );
      if (!result) throw documentVersionNotFound();
      return result.run;
    } finally {
      activeRequests--;
    }
  };
}

export async function runDocumentIngestion(
  db: Database,
  storageDirectory: string,
  projectId: string,
  knowledgeBaseId: string,
  documentVersionId: string,
  {
    chunking = defaultChunkingOptions,
    embeddingModel = embeddingSettings.model,
    client,
  }: DocumentEmbeddingOptions = {},
) {
  validateChunkingOptions(chunking);
  const { sizeTokens, overlapTokens } = chunking;
  if (sizeTokens > maxEmbeddingInputTokens) {
    throw new RangeError(
      `Chunk size cannot exceed ${maxEmbeddingInputTokens} tokens for embedding.`,
    );
  }
  const attempt = await db.transaction(async (tx) => {
    const version = await findActiveDocumentVersion(
      tx,
      projectId,
      knowledgeBaseId,
      documentVersionId,
      "key share",
    );
    if (!version) return undefined;
    const settings = {
      documentVersionId,
      processingVersion:
        version.mediaType === pdfMediaType ? pdfProcessingVersion : textProcessingVersion,
      embeddingModel,
      sizeTokens,
      overlapTokens,
    };
    const run = await insertIngestionRun(tx, settings);
    return { runId: run.id, version, settings };
  });
  if (!attempt) return undefined;
  publishDocumentChange(knowledgeBaseId);

  const { runId, version, settings } = attempt;
  try {
    const existing = await countStoredChunks(db, settings);
    let prepared: Awaited<ReturnType<typeof embedDocumentChunks>> | undefined;
    if (existing === 0) {
      const text = await readNormalizedDocument(storageDirectory, version);
      const chunks = chunkDocumentText(text, settings, maxDocumentChunks);
      await updateIngestionStage(db, runId, "embedding");
      publishDocumentChange(knowledgeBaseId);
      prepared = await embedDocumentChunks(documentVersionId, chunks, client, embeddingModel);
    }
    await updateIngestionStage(db, runId, "storing");
    publishDocumentChange(knowledgeBaseId);

    const run = await db.transaction(async (tx) => {
      // Keep provider requests outside the transaction, then serialize writes for this version.
      const current = await findActiveDocumentVersion(
        tx,
        projectId,
        knowledgeBaseId,
        documentVersionId,
        "update",
      );
      if (!current) return undefined;

      const stored = await countStoredChunks(tx, settings);
      const reused = stored > 0;
      let chunkCount = stored;
      if (!reused) {
        if (!prepared) throw new Error("Stored chunks are no longer available.");
        chunkCount = prepared.chunks.length;
        await insertEmbeddedChunks(tx, settings, prepared.chunks);
      }

      const completed = await completeIngestionRun(tx, runId, chunkCount, reused);
      if (!completed) throw new Error("Ingestion run deadline elapsed.");
      return completed;
    });
    if (run) publishDocumentChange(knowledgeBaseId);
    return run ? { run } : undefined;
  } catch (error) {
    const failed = await failIngestionRun(db, runId);
    if (failed) {
      publishDocumentChange(knowledgeBaseId);
      return { run: failed, error };
    }

    // A status check may have already marked this run interrupted, or the commit may have succeeded.
    const current = await findIngestionRun(db, runId);
    if (!current) return undefined;
    return current.status === "ready" ? { run: current } : { run: current, error };
  }
}

export async function persistDocumentVersionChunks(
  db: Database,
  storageDirectory: string,
  projectId: string,
  knowledgeBaseId: string,
  documentVersionId: string,
  options?: DocumentEmbeddingOptions,
) {
  const result = await runDocumentIngestion(
    db,
    storageDirectory,
    projectId,
    knowledgeBaseId,
    documentVersionId,
    options,
  );
  if (!result) return undefined;
  if ("error" in result) throw result.error;
  return { documentVersionId, chunkCount: result.run.chunkCount, reused: result.run.reused };
}
