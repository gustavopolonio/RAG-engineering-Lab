import { json, Router } from "express";
import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { readProjectId } from "../projects/validation.ts";
import {
  createKnowledgeBase,
  deleteKnowledgeBase,
  listKnowledgeBases,
  renameKnowledgeBase,
} from "./service.ts";
import { readKnowledgeBaseId, readKnowledgeBaseName } from "./validation.ts";

type ProjectParams = { projectId: string };
type KnowledgeBaseParams = ProjectParams & { knowledgeBaseId: string };

const parseJson = json();

export function createKnowledgeBasesRouter(db: Database) {
  const router = Router({ mergeParams: true });

  router.get<ProjectParams>("/", async (request, response) => {
    const projectId = readProjectId(request.params.projectId);
    const result = await listKnowledgeBases(db, projectId);
    if (!result) {
      throw new ApiError(404, "PROJECT_NOT_FOUND", "Project not found.");
    }
    response.json(result);
  });

  router.post<ProjectParams>("/", parseJson, async (request, response) => {
    const projectId = readProjectId(request.params.projectId);
    const name = readKnowledgeBaseName(request.body);
    const knowledgeBase = await createKnowledgeBase(db, projectId, name);
    if (!knowledgeBase) {
      throw new ApiError(404, "PROJECT_NOT_FOUND", "Project not found.");
    }
    response.status(201).json(knowledgeBase);
  });

  router.patch<KnowledgeBaseParams>("/:knowledgeBaseId", parseJson, async (request, response) => {
    const projectId = readProjectId(request.params.projectId);
    const knowledgeBaseId = readKnowledgeBaseId(request.params.knowledgeBaseId);
    const name = readKnowledgeBaseName(request.body);
    const updated = await renameKnowledgeBase(db, projectId, knowledgeBaseId, name);
    if (!updated) {
      throw new ApiError(404, "KNOWLEDGE_BASE_NOT_FOUND", "Knowledge base not found.");
    }
    response.json(updated);
  });

  router.delete<KnowledgeBaseParams>("/:knowledgeBaseId", async (request, response) => {
    const projectId = readProjectId(request.params.projectId);
    const knowledgeBaseId = readKnowledgeBaseId(request.params.knowledgeBaseId);
    const deleted = await deleteKnowledgeBase(db, projectId, knowledgeBaseId);
    if (!deleted) {
      throw new ApiError(404, "KNOWLEDGE_BASE_NOT_FOUND", "Knowledge base not found.");
    }
    response.status(204).end();
  });

  return router;
}
