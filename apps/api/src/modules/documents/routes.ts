import { json, Router } from "express";
import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { findKnowledgeBase } from "../knowledge-bases/service.ts";
import { readKnowledgeBaseId } from "../knowledge-bases/validation.ts";
import { readProjectId } from "../projects/validation.ts";
import { deleteDocument } from "./deletion.ts";
import { createDocument, listDocumentIngestionRuns, runDocumentIngestion } from "./service.ts";
import {
  readDocumentId,
  readDocumentUpload,
  readDocumentVersionId,
  readIngestionOptions,
} from "./validation.ts";

type DocumentUploadParams = { projectId: string; knowledgeBaseId: string };
type IngestionParams = DocumentUploadParams & { documentVersionId: string };
type DocumentParams = DocumentUploadParams & { documentId: string };
type DocumentVersionParams = DocumentParams & { documentVersionId: string };
const parseJson = json();
const maxActiveIngestionRequests = 2;

export function createDocumentsRouter(db: Database, storageDirectory: string) {
  const router = Router({ mergeParams: true });
  let activeIngestionRequests = 0;

  router.post<DocumentUploadParams>("/", async (request, response) => {
    const projectId = readProjectId(request.params.projectId);
    const knowledgeBaseId = readKnowledgeBaseId(request.params.knowledgeBaseId);
    const knowledgeBase = await findKnowledgeBase(db, projectId, knowledgeBaseId);
    if (!knowledgeBase) {
      throw new ApiError(404, "KNOWLEDGE_BASE_NOT_FOUND", "Knowledge base not found.");
    }

    const { file, mediaType } = await readDocumentUpload(request, response);
    const created = await createDocument(db, storageDirectory, projectId, knowledgeBaseId, {
      filename: file.originalname,
      mediaType,
      bytes: file.buffer,
    });
    if (!created) {
      throw new ApiError(404, "KNOWLEDGE_BASE_NOT_FOUND", "Knowledge base not found.");
    }
    response.status(created.duplicate ? 200 : 201).json({ ...created, stored: true });
  });

  router.post<IngestionParams>(
    "/:documentVersionId/ingestion-runs",
    parseJson,
    async (request, response) => {
      const projectId = readProjectId(request.params.projectId);
      const knowledgeBaseId = readKnowledgeBaseId(request.params.knowledgeBaseId);
      const documentVersionId = readDocumentVersionId(request.params.documentVersionId);
      if (request.is("application/json") === false && request.get("content-length") !== "0") {
        throw new ApiError(415, "INVALID_INGESTION_CONTENT_TYPE", "Send application/json.");
      }
      const chunking = readIngestionOptions(request.body);
      if (activeIngestionRequests >= maxActiveIngestionRequests) {
        throw new ApiError(429, "INGESTION_BUSY", "Ingestion capacity is full. Try again shortly.");
      }

      activeIngestionRequests++;
      try {
        const result = await runDocumentIngestion(
          db,
          storageDirectory,
          projectId,
          knowledgeBaseId,
          documentVersionId,
          { chunking },
        );
        if (!result) {
          throw new ApiError(404, "DOCUMENT_VERSION_NOT_FOUND", "Document version not found.");
        }
        response.status(201).json(result.run);
      } finally {
        activeIngestionRequests--;
      }
    },
  );

  router.get<IngestionParams>("/:documentVersionId/ingestion-runs", async (request, response) => {
    const projectId = readProjectId(request.params.projectId);
    const knowledgeBaseId = readKnowledgeBaseId(request.params.knowledgeBaseId);
    const documentVersionId = readDocumentVersionId(request.params.documentVersionId);
    const runs = await listDocumentIngestionRuns(db, projectId, knowledgeBaseId, documentVersionId);
    if (!runs) {
      throw new ApiError(404, "DOCUMENT_VERSION_NOT_FOUND", "Document version not found.");
    }
    response.set("Cache-Control", "no-store").json({ uploadStatus: "uploaded", runs });
  });

  router.delete<DocumentParams>("/:documentId", async (request, response) => {
    const projectId = readProjectId(request.params.projectId);
    const knowledgeBaseId = readKnowledgeBaseId(request.params.knowledgeBaseId);
    const documentId = readDocumentId(request.params.documentId);
    if (!(await deleteDocument(db, storageDirectory, projectId, knowledgeBaseId, documentId))) {
      throw new ApiError(404, "DOCUMENT_NOT_FOUND", "Document not found.");
    }
    response.status(204).end();
  });

  router.delete<DocumentVersionParams>(
    "/:documentId/versions/:documentVersionId",
    async (request, response) => {
      const projectId = readProjectId(request.params.projectId);
      const knowledgeBaseId = readKnowledgeBaseId(request.params.knowledgeBaseId);
      const documentId = readDocumentId(request.params.documentId);
      const versionId = readDocumentVersionId(request.params.documentVersionId);
      if (
        !(await deleteDocument(
          db,
          storageDirectory,
          projectId,
          knowledgeBaseId,
          documentId,
          versionId,
        ))
      ) {
        throw new ApiError(404, "DOCUMENT_VERSION_NOT_FOUND", "Document version not found.");
      }
      response.status(204).end();
    },
  );

  return router;
}
