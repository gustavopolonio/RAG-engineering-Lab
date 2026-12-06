import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type OpenAI from "openai";
import type { Database } from "../../db/client.ts";
import {
  documentChunks,
  documentIngestionRuns,
  documents,
  documentVersions,
  knowledgeBases,
} from "../../db/schema.ts";
import { logger } from "../../logger.ts";
import { findKnowledgeBase } from "../knowledge-bases/service.ts";
import {
  chunkDocumentText,
  defaultChunkingOptions,
  validateChunkingOptions,
  type ChunkingOptions,
} from "./chunking.ts";
import { embedDocumentChunks, embeddingSettings, maxDocumentChunks } from "./embeddings.ts";
import { readOriginalDocument, writeOriginalDocument } from "./storage.ts";
import { decodeDocumentText, normalizeDocumentText } from "./text.ts";

type OriginalDocument = {
  filename: string;
  mediaType: string;
  bytes: Buffer;
};

type DocumentEmbeddingOptions = { chunking?: ChunkingOptions; client?: OpenAI };

export async function createDocument(
  db: Database,
  storageDirectory: string,
  projectId: string,
  knowledgeBaseId: string,
  { filename, mediaType, bytes }: OriginalDocument,
) {
  const storageKey = randomUUID();
  const contentHash = createHash("sha256").update(bytes).digest("hex");
  let fileWritten = false;

  try {
    return await db.transaction(async (tx) => {
      // The knowledge base could have been deleted while the request body was arriving.
      if (!(await findKnowledgeBase(tx, projectId, knowledgeBaseId, true))) {
        return undefined;
      }

      const [inserted] = await tx
        .insert(documents)
        .values({ knowledgeBaseId, uploadContentHash: contentHash })
        .onConflictDoNothing({ target: [documents.knowledgeBaseId, documents.uploadContentHash] })
        .returning({
          id: documents.id,
        });
      const version = 1;
      if (!inserted) {
        const [existing] = await tx
          .select({
            documentId: documents.id,
            documentVersionId: documentVersions.id,
            version: documentVersions.version,
            filename: documentVersions.filename,
            mediaType: documentVersions.mediaType,
            sizeBytes: documentVersions.sizeBytes,
          })
          .from(documents)
          .innerJoin(documentVersions, eq(documents.id, documentVersions.documentId))
          .where(
            and(
              eq(documents.knowledgeBaseId, knowledgeBaseId),
              eq(documents.uploadContentHash, contentHash),
              eq(documentVersions.version, version),
              isNull(documentVersions.deletedAt),
            ),
          );
        if (!existing) throw new Error("The existing upload version could not be found.");
        return { ...existing, duplicate: true };
      }

      const documentId = inserted.id;
      const sizeBytes = bytes.length;
      const [{ id: documentVersionId }] = await tx
        .insert(documentVersions)
        .values({ documentId, version, filename, mediaType, sizeBytes, storageKey, contentHash })
        .returning({ id: documentVersions.id });

      await writeOriginalDocument(storageDirectory, storageKey, bytes);
      fileWritten = true;
      return {
        documentId,
        documentVersionId,
        version,
        filename,
        mediaType,
        sizeBytes,
        duplicate: false,
      };
    });
  } catch (error) {
    // A lost connection at commit can leave the transaction outcome unknown.
    if (fileWritten) {
      logger.error({ storageKey }, "Document commit failed after writing the original file.");
    }
    throw error;
  }
}

function scopedDocumentVersion(
  db: Pick<Database, "select">,
  projectId: string,
  knowledgeBaseId: string,
  documentVersionId: string,
) {
  return db
    .select({ storageKey: documentVersions.storageKey })
    .from(documentVersions)
    .innerJoin(documents, eq(documents.id, documentVersions.documentId))
    .innerJoin(knowledgeBases, eq(knowledgeBases.id, documents.knowledgeBaseId))
    .where(
      and(
        eq(documentVersions.id, documentVersionId),
        eq(knowledgeBases.id, knowledgeBaseId),
        eq(knowledgeBases.projectId, projectId),
        isNull(documentVersions.deletedAt),
      ),
    );
}

async function readNormalizedDocument(storageDirectory: string, storageKey: string) {
  const bytes = await readOriginalDocument(storageDirectory, storageKey);
  return normalizeDocumentText(decodeDocumentText(bytes));
}

export async function extractDocumentVersionText(
  db: Database,
  storageDirectory: string,
  projectId: string,
  knowledgeBaseId: string,
  documentVersionId: string,
) {
  const [version] = await scopedDocumentVersion(db, projectId, knowledgeBaseId, documentVersionId);
  if (!version) {
    return undefined;
  }

  return readNormalizedDocument(storageDirectory, version.storageKey);
}

export async function chunkDocumentVersion(
  db: Database,
  storageDirectory: string,
  projectId: string,
  knowledgeBaseId: string,
  documentVersionId: string,
  options?: ChunkingOptions,
) {
  const text = await extractDocumentVersionText(
    db,
    storageDirectory,
    projectId,
    knowledgeBaseId,
    documentVersionId,
  );
  if (text === undefined) {
    return undefined;
  }
  return { documentVersionId, chunks: chunkDocumentText(text, options) };
}

export async function embedDocumentVersion(
  db: Database,
  storageDirectory: string,
  projectId: string,
  knowledgeBaseId: string,
  documentVersionId: string,
  { chunking, client }: DocumentEmbeddingOptions = {},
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
  return embedDocumentChunks(document.documentVersionId, document.chunks, client);
}

// Bump this when extraction, normalization, tokenization, or windowing changes.
const processingVersion = "utf8-lf-cl100k-fixed-v1";
const insertBatchSize = 256;
const runDeadline = sql`clock_timestamp() + interval '60 seconds'`;
const expired = sql<boolean>`${documentIngestionRuns.deadlineAt} <= clock_timestamp()`;

function activeRun(runId: string) {
  return and(
    eq(documentIngestionRuns.id, runId),
    eq(documentIngestionRuns.status, "processing"),
    sql`${documentIngestionRuns.deadlineAt} > clock_timestamp()`,
  );
}

async function updateIngestionStage(db: Database, runId: string, stage: "embedding" | "storing") {
  const [updated] = await db
    .update(documentIngestionRuns)
    .set({ stage })
    .where(activeRun(runId))
    .returning({ id: documentIngestionRuns.id });
  if (!updated) throw new Error("Ingestion run deadline elapsed.");
}

export async function listDocumentIngestionRuns(
  db: Database,
  projectId: string,
  knowledgeBaseId: string,
  documentVersionId: string,
) {
  const [version] = await scopedDocumentVersion(db, projectId, knowledgeBaseId, documentVersionId);
  if (!version) return undefined;

  const forVersion = eq(documentIngestionRuns.documentVersionId, documentVersionId);
  await db
    .update(documentIngestionRuns)
    .set({ status: "failed", failureReason: "interrupted", finishedAt: sql`clock_timestamp()` })
    .where(and(forVersion, eq(documentIngestionRuns.status, "processing"), expired));

  return db
    .select()
    .from(documentIngestionRuns)
    .where(forVersion)
    .orderBy(desc(documentIngestionRuns.startedAt), documentIngestionRuns.id)
    .limit(20);
}

export async function runDocumentIngestion(
  db: Database,
  storageDirectory: string,
  projectId: string,
  knowledgeBaseId: string,
  documentVersionId: string,
  { chunking = defaultChunkingOptions, client }: DocumentEmbeddingOptions = {},
) {
  validateChunkingOptions(chunking);
  const { sizeTokens, overlapTokens } = chunking;
  const settings = {
    documentVersionId,
    processingVersion,
    embeddingModel: embeddingSettings.model,
    sizeTokens,
    overlapTokens,
  };
  const sameSettings = and(
    eq(documentChunks.documentVersionId, documentVersionId),
    eq(documentChunks.processingVersion, processingVersion),
    eq(documentChunks.embeddingModel, embeddingSettings.model),
    eq(documentChunks.sizeTokens, sizeTokens),
    eq(documentChunks.overlapTokens, overlapTokens),
  );

  const attempt = await db.transaction(async (tx) => {
    const [version] = await scopedDocumentVersion(
      tx,
      projectId,
      knowledgeBaseId,
      documentVersionId,
    ).for("key share", { of: documentVersions });
    if (!version) return undefined;
    const [run] = await tx
      .insert(documentIngestionRuns)
      .values({
        ...settings,
        status: "processing",
        stage: "chunking",
        deadlineAt: runDeadline,
      })
      .returning({ id: documentIngestionRuns.id });
    return { runId: run.id, storageKey: version.storageKey };
  });
  if (!attempt) return undefined;

  const { runId, storageKey } = attempt;
  try {
    const existing = await db.$count(documentChunks, sameSettings);
    let prepared: Awaited<ReturnType<typeof embedDocumentChunks>> | undefined;
    if (existing === 0) {
      const text = await readNormalizedDocument(storageDirectory, storageKey);
      const chunks = chunkDocumentText(text, settings, maxDocumentChunks);
      await updateIngestionStage(db, runId, "embedding");
      prepared = await embedDocumentChunks(documentVersionId, chunks, client);
    }
    await updateIngestionStage(db, runId, "storing");

    const run = await db.transaction(async (tx) => {
      // Keep provider requests outside the transaction, then serialize writes for this version.
      const [current] = await scopedDocumentVersion(
        tx,
        projectId,
        knowledgeBaseId,
        documentVersionId,
      ).for("update", { of: documentVersions });
      if (!current) return undefined;

      const stored = await tx.$count(documentChunks, sameSettings);
      const reused = stored > 0;
      let chunkCount = stored;
      if (!reused) {
        if (!prepared) throw new Error("Stored chunks are no longer available.");
        chunkCount = prepared.chunks.length;
        for (let start = 0; start < chunkCount; start += insertBatchSize) {
          const rows = prepared.chunks
            .slice(start, start + insertBatchSize)
            .map((chunk, index) => ({
              ...settings,
              ...chunk,
              position: start + index,
            }));
          await tx.insert(documentChunks).values(rows);
        }
      }

      const [completed] = await tx
        .update(documentIngestionRuns)
        .set({
          status: "ready",
          stage: "complete",
          chunkCount,
          reused,
          finishedAt: sql`clock_timestamp()`,
        })
        .where(activeRun(runId))
        .returning();
      if (!completed) throw new Error("Ingestion run deadline elapsed.");
      return completed;
    });
    return run ? { run } : undefined;
  } catch (error) {
    const forRun = eq(documentIngestionRuns.id, runId);
    const [failed] = await db
      .update(documentIngestionRuns)
      .set({
        status: "failed",
        failureReason: sql`case when ${expired} then 'interrupted' else 'processing_failed' end`,
        finishedAt: sql`clock_timestamp()`,
      })
      .where(and(forRun, eq(documentIngestionRuns.status, "processing")))
      .returning();
    if (failed) return { run: failed, error };

    // A status check may have already marked this run interrupted, or the commit may have succeeded.
    const [current] = await db.select().from(documentIngestionRuns).where(forRun);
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
