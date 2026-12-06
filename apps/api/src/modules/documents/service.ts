import type { Database } from "../../db/client.ts";
import { chunkDocumentText, type ChunkingOptions } from "./chunking.ts";
import { findActiveDocumentVersion } from "./queries.ts";
import { readOriginalDocument } from "./storage.ts";
import { decodeDocumentText, normalizeDocumentText } from "./text.ts";

export async function readNormalizedDocument(storageDirectory: string, storageKey: string) {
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
  const version = await findActiveDocumentVersion(
    db,
    projectId,
    knowledgeBaseId,
    documentVersionId,
  );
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
