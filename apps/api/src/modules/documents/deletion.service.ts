import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { invalidateEvaluationRunsForDocuments } from "../evaluation/run.queries.ts";
import { findKnowledgeBase } from "../knowledge-bases/queries.ts";
import { invalidatePipelineRunsForDocuments } from "../pipelines/run.queries.ts";
import { publishDocumentChange } from "./events.ts";
import { interruptIngestionRuns } from "./ingestion.queries.ts";
import {
  deleteDocumentChunks,
  lockDocumentVersions,
  markDocumentVersionsDeleted,
  markOriginalCleaned,
  releaseUploadHash,
} from "./queries.ts";
import { removeOriginalDocument } from "./storage.ts";
import {
  readDocumentId,
  readDocumentScope,
  readDocumentVersionId,
  type DocumentScope,
} from "./validation.ts";

type DocumentParams = DocumentScope & { documentId: string };
type DocumentVersionParams = DocumentParams & { documentVersionId: string };

async function removeDocumentContent(
  db: Database,
  storageDirectory: string,
  { projectId, knowledgeBaseId }: DocumentScope,
  documentId: string,
  versionId?: string,
) {
  const pending = await db.transaction(async (tx) => {
    // Order this operation with uploads before releasing the initial upload's digest.
    if (!(await findKnowledgeBase(tx, projectId, knowledgeBaseId, "update"))) return undefined;
    const versions = await lockDocumentVersions(tx, knowledgeBaseId, documentId, versionId);
    if (versions.length === 0) return undefined;

    const versionIds = versions.map(({ id }) => id);
    await markDocumentVersionsDeleted(tx, versionIds);
    await deleteDocumentChunks(tx, versionIds);
    await interruptIngestionRuns(tx, versionIds);
    await invalidatePipelineRunsForDocuments(tx, versionIds);
    await invalidateEvaluationRunsForDocuments(tx, versionIds);
    if (versions.some(({ version }) => version === 1)) {
      await releaseUploadHash(tx, documentId);
    }
    return versions.filter(({ storageCleanedAt }) => storageCleanedAt === null);
  });
  if (!pending) return false;
  if (pending.length === 0) return true;
  publishDocumentChange(knowledgeBaseId);

  // The tombstone is committed before unlinking. Retrying safely handles an already absent file.
  try {
    for (const version of pending) {
      await removeOriginalDocument(storageDirectory, version.storageKey);
      await markOriginalCleaned(db, version.id);
    }
  } finally {
    publishDocumentChange(knowledgeBaseId);
  }
  return true;
}

export async function deleteDocument(
  db: Database,
  storageDirectory: string,
  params: DocumentParams,
) {
  const scope = readDocumentScope(params);
  const documentId = readDocumentId(params.documentId);
  if (!(await removeDocumentContent(db, storageDirectory, scope, documentId))) {
    throw new ApiError(404, "DOCUMENT_NOT_FOUND", "Document not found.");
  }
}

export async function deleteDocumentVersion(
  db: Database,
  storageDirectory: string,
  params: DocumentVersionParams,
) {
  const scope = readDocumentScope(params);
  const documentId = readDocumentId(params.documentId);
  const versionId = readDocumentVersionId(params.documentVersionId);
  if (!(await removeDocumentContent(db, storageDirectory, scope, documentId, versionId))) {
    throw new ApiError(404, "DOCUMENT_VERSION_NOT_FOUND", "Document version not found.");
  }
}
