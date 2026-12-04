import { Router } from "express";
import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { findKnowledgeBase } from "../knowledge-bases/service.ts";
import { readKnowledgeBaseId } from "../knowledge-bases/validation.ts";
import { readProjectId } from "../projects/validation.ts";
import { createDocument } from "./service.ts";
import { readDocumentUpload } from "./validation.ts";

type DocumentUploadParams = { projectId: string; knowledgeBaseId: string };

export function createDocumentsRouter(db: Database, storageDirectory: string) {
  const router = Router({ mergeParams: true });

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
    response.status(201).json({ ...created, stored: true });
  });

  return router;
}
