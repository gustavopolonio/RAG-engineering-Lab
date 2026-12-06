import { json, Router } from "express";
import type { Database } from "../../db/client.ts";
import {
  createKnowledgeBase,
  deleteKnowledgeBase,
  listKnowledgeBases,
  renameKnowledgeBase,
} from "./service.ts";

type ProjectParams = { projectId: string };
type KnowledgeBaseParams = ProjectParams & { knowledgeBaseId: string };

const parseJson = json();

export function createKnowledgeBasesRouter(db: Database) {
  const router = Router({ mergeParams: true });

  router.get<ProjectParams>("/", async (request, response) => {
    response.json(await listKnowledgeBases(db, request.params.projectId));
  });

  router.post<ProjectParams>("/", parseJson, async (request, response) => {
    const knowledgeBase = await createKnowledgeBase(db, request.params.projectId, request.body);
    response.status(201).json(knowledgeBase);
  });

  router.patch<KnowledgeBaseParams>("/:knowledgeBaseId", parseJson, async (request, response) => {
    const { projectId, knowledgeBaseId } = request.params;
    response.json(await renameKnowledgeBase(db, projectId, knowledgeBaseId, request.body));
  });

  router.delete<KnowledgeBaseParams>("/:knowledgeBaseId", async (request, response) => {
    const { projectId, knowledgeBaseId } = request.params;
    await deleteKnowledgeBase(db, projectId, knowledgeBaseId);
    response.status(204).end();
  });

  return router;
}
