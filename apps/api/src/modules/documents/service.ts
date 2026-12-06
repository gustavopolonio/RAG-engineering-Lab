import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type OpenAI from "openai";
import type { Database } from "../../db/client.ts";
import { documentChunks, documents, documentVersions, knowledgeBases } from "../../db/schema.ts";
import { logger } from "../../logger.ts";
import { findKnowledgeBase } from "../knowledge-bases/service.ts";
import {
  chunkDocumentText,
  defaultChunkingOptions,
  validateChunkingOptions,
  type ChunkingOptions,
} from "./chunking.ts";
import { embedDocumentChunks, embeddingSettings } from "./embeddings.ts";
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
  let fileWritten = false;

  try {
    return await db.transaction(async (tx) => {
      // The knowledge base could have been deleted while the request body was arriving.
      if (!(await findKnowledgeBase(tx, projectId, knowledgeBaseId, true))) {
        return undefined;
      }

      const [{ id: documentId }] = await tx
        .insert(documents)
        .values({ knowledgeBaseId })
        .returning({
          id: documents.id,
        });
      const version = 1;
      const sizeBytes = bytes.length;
      const [{ id: documentVersionId }] = await tx
        .insert(documentVersions)
        .values({ documentId, version, filename, mediaType, sizeBytes, storageKey })
        .returning({ id: documentVersions.id });

      await writeOriginalDocument(storageDirectory, storageKey, bytes);
      fileWritten = true;
      return { documentId, documentVersionId, version, filename, mediaType, sizeBytes };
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

export async function persistDocumentVersionChunks(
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

  const [version] = await scopedDocumentVersion(db, projectId, knowledgeBaseId, documentVersionId);
  if (!version) return undefined;

  const existing = await db.$count(documentChunks, sameSettings);
  if (existing > 0) return { documentVersionId, chunkCount: existing, reused: true };

  const text = await readNormalizedDocument(storageDirectory, version.storageKey);
  const chunks = chunkDocumentText(text, settings);
  const embedded = await embedDocumentChunks(documentVersionId, chunks, client);

  return db.transaction(async (tx) => {
    // Keep provider requests outside the transaction, then serialize writes for this version.
    const [current] = await scopedDocumentVersion(
      tx,
      projectId,
      knowledgeBaseId,
      documentVersionId,
    ).for("update", { of: documentVersions });
    if (!current) return undefined;

    const stored = await tx.$count(documentChunks, sameSettings);
    if (stored > 0) return { documentVersionId, chunkCount: stored, reused: true };

    for (let start = 0; start < embedded.chunks.length; start += insertBatchSize) {
      const rows = embedded.chunks.slice(start, start + insertBatchSize).map((chunk, index) => ({
        ...settings,
        ...chunk,
        position: start + index,
      }));
      await tx.insert(documentChunks).values(rows);
    }
    return { documentVersionId, chunkCount: embedded.chunks.length, reused: false };
  });
}
