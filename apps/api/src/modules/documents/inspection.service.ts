import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { findIngestionRun, selectStoredChunks } from "./ingestion.queries.ts";
import { extractPdfText, pdfMediaType } from "./pdf.ts";
import { findActiveDocumentVersion } from "./queries.ts";
import { readOriginalDocument } from "./storage.ts";
import { normalizeDocumentText } from "./text.ts";
import {
  readChunkOffset,
  readDocumentScope,
  readDocumentVersionId,
  readIngestionRunId,
  type DocumentScope,
} from "./validation.ts";

type VersionScope = DocumentScope & { documentVersionId: string };
const pageSize = 25;

export async function inspectOriginalDocument(
  db: Database,
  storageDirectory: string,
  params: VersionScope,
) {
  const { projectId, knowledgeBaseId } = readDocumentScope(params);
  const versionId = readDocumentVersionId(params.documentVersionId);
  const { bytes, mediaType } = await db.transaction(async (tx) => {
    const version = await findActiveDocumentVersion(
      tx,
      projectId,
      knowledgeBaseId,
      versionId,
      "key share",
    );
    if (!version)
      throw new ApiError(404, "DOCUMENT_VERSION_NOT_FOUND", "Document version not found.");
    const bytes = await readOriginalDocument(storageDirectory, version.storageKey);
    return { bytes, mediaType: version.mediaType };
  });
  const text =
    mediaType === pdfMediaType
      ? normalizeDocumentText(await extractPdfText(bytes))
      : bytes.toString("utf8");
  return { text };
}

export function inspectIngestionRunChunks(
  db: Database,
  params: VersionScope & { runId: string },
  queryOffset: unknown,
) {
  const { projectId, knowledgeBaseId } = readDocumentScope(params);
  const versionId = readDocumentVersionId(params.documentVersionId);
  const runId = readIngestionRunId(params.runId);
  const offset = readChunkOffset(queryOffset);

  return db.transaction(async (tx) => {
    if (
      !(await findActiveDocumentVersion(tx, projectId, knowledgeBaseId, versionId, "key share"))
    ) {
      throw new ApiError(404, "DOCUMENT_VERSION_NOT_FOUND", "Document version not found.");
    }
    const run = await findIngestionRun(tx, runId);
    if (!run || run.documentVersionId !== versionId) {
      throw new ApiError(404, "INGESTION_RUN_NOT_FOUND", "Ingestion run not found.");
    }
    if (run.status !== "ready" || run.chunkCount === null) {
      throw new ApiError(
        409,
        "INGESTION_RUN_NOT_READY",
        "Chunks are available after ingestion succeeds.",
      );
    }

    const chunks = await selectStoredChunks(tx, run, offset, pageSize);
    const nextOffset = offset + chunks.length;
    return {
      chunks,
      offset,
      pageSize,
      total: run.chunkCount,
      nextOffset: chunks.length && nextOffset < run.chunkCount ? nextOffset : null,
    };
  });
}
