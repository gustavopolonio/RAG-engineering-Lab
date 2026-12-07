import { createHash, randomUUID } from "node:crypto";
import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { logger } from "../../logger.ts";
import { findKnowledgeBase } from "../knowledge-bases/queries.ts";
import { publishDocumentChange } from "./events.ts";
import { findDuplicateUpload, insertDocumentVersion, reserveDocumentUpload } from "./queries.ts";
import { writeOriginalDocument } from "./storage.ts";
import {
  readDocumentScope,
  readDocumentUpload,
  type DocumentScope,
  type DocumentUploadFile,
} from "./validation.ts";

function knowledgeBaseNotFound() {
  return new ApiError(404, "KNOWLEDGE_BASE_NOT_FOUND", "Knowledge base not found.");
}

export async function uploadDocument(
  db: Database,
  storageDirectory: string,
  scope: DocumentScope,
  readFile: () => Promise<DocumentUploadFile | undefined>,
) {
  const { projectId, knowledgeBaseId } = readDocumentScope(scope);
  if (!(await findKnowledgeBase(db, projectId, knowledgeBaseId))) {
    throw knowledgeBaseNotFound();
  }
  const { filename, mediaType, bytes } = await readDocumentUpload(await readFile());
  const storageKey = randomUUID();
  const contentHash = createHash("sha256").update(bytes).digest("hex");
  let fileWritten = false;

  try {
    const uploaded = await db.transaction(async (tx) => {
      // The knowledge base could have been deleted while the request body was arriving.
      if (!(await findKnowledgeBase(tx, projectId, knowledgeBaseId, "key share"))) {
        throw knowledgeBaseNotFound();
      }

      const inserted = await reserveDocumentUpload(tx, knowledgeBaseId, contentHash);
      if (!inserted) {
        const existing = await findDuplicateUpload(tx, knowledgeBaseId, contentHash);
        if (!existing) throw new Error("The existing upload version could not be found.");
        return { ...existing, duplicate: true, stored: true };
      }

      const documentId = inserted.id;
      const version = 1;
      const sizeBytes = bytes.length;
      const { id: documentVersionId } = await insertDocumentVersion(tx, {
        documentId,
        version,
        filename,
        mediaType,
        sizeBytes,
        storageKey,
        contentHash,
      });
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
        stored: true,
      };
    });
    if (!uploaded.duplicate) publishDocumentChange(knowledgeBaseId);
    return uploaded;
  } catch (error) {
    // A lost connection at commit can leave the transaction outcome unknown.
    if (fileWritten) {
      logger.error({ storageKey }, "Document commit failed after writing the original file.");
    }
    throw error;
  }
}
