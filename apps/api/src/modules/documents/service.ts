import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type OpenAI from "openai";
import type { Database } from "../../db/client.ts";
import { documents, documentVersions, knowledgeBases } from "../../db/schema.ts";
import { logger } from "../../logger.ts";
import { findKnowledgeBase } from "../knowledge-bases/service.ts";
import { chunkDocumentText, type ChunkingOptions } from "./chunking.ts";
import { embedDocumentChunks } from "./embeddings.ts";
import { readOriginalDocument, writeOriginalDocument } from "./storage.ts";
import { decodeDocumentText, normalizeDocumentText } from "./text.ts";

type OriginalDocument = {
  filename: string;
  mediaType: string;
  bytes: Buffer;
};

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

export async function extractDocumentVersionText(
  db: Database,
  storageDirectory: string,
  projectId: string,
  knowledgeBaseId: string,
  documentVersionId: string,
) {
  const [version] = await db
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
  if (!version) {
    return undefined;
  }

  const bytes = await readOriginalDocument(storageDirectory, version.storageKey);
  return normalizeDocumentText(decodeDocumentText(bytes));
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
  { chunking, client }: { chunking?: ChunkingOptions; client?: OpenAI } = {},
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
