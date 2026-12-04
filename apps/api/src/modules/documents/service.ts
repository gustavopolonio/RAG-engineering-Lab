import { randomUUID } from "node:crypto";
import type { Database } from "../../db/client.ts";
import { documents, documentVersions } from "../../db/schema.ts";
import { logger } from "../../logger.ts";
import { findKnowledgeBase } from "../knowledge-bases/service.ts";
import { writeOriginalDocument } from "./storage.ts";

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
