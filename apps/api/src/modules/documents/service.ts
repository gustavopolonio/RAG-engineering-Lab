import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { findKnowledgeBase } from "../knowledge-bases/queries.ts";
import { chunkDocumentText, type ChunkingOptions } from "./chunking.ts";
import { extractPdfText, pdfMediaType } from "./pdf.ts";
import { findActiveDocumentVersion, selectKnowledgeBaseDocumentVersions } from "./queries.ts";
import { readOriginalDocument } from "./storage.ts";
import { decodeDocumentText, normalizeDocumentText } from "./text.ts";
import { readDocumentScope, type DocumentScope } from "./validation.ts";

export async function requireDocumentScope(db: Database, scope: DocumentScope) {
  const { projectId, knowledgeBaseId } = readDocumentScope(scope);
  if (!(await findKnowledgeBase(db, projectId, knowledgeBaseId))) {
    throw new ApiError(404, "KNOWLEDGE_BASE_NOT_FOUND", "Knowledge base not found.");
  }
  return { projectId, knowledgeBaseId };
}

export async function listKnowledgeBaseDocuments(db: Database, scope: DocumentScope) {
  const { projectId, knowledgeBaseId } = await requireDocumentScope(db, scope);
  return selectKnowledgeBaseDocumentVersions(db, projectId, knowledgeBaseId);
}

export async function readNormalizedDocument(
  storageDirectory: string,
  { storageKey, mediaType }: { storageKey: string; mediaType: string },
) {
  const bytes = await readOriginalDocument(storageDirectory, storageKey);
  const text = mediaType === pdfMediaType ? await extractPdfText(bytes) : decodeDocumentText(bytes);
  return normalizeDocumentText(text);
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

  return readNormalizedDocument(storageDirectory, version);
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
