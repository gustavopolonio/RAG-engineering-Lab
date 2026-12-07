import { json, Router, type RequestHandler } from "express";
import type OpenAI from "openai";
import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import {
  createRetriever,
  listIndexCandidates,
  listIndexVersions,
  publishIndexVersion,
} from "./service.ts";
import { readIndexPublication, readRetrievalSearch } from "./validation.ts";

type ProjectParams = { projectId: string };
type KnowledgeBaseParams = ProjectParams & { knowledgeBaseId: string };

const requireJson: RequestHandler = (request, response, next) => {
  response.set("Cache-Control", "no-store");
  if (!request.is("application/json")) {
    throw new ApiError(415, "INVALID_RETRIEVAL_CONTENT_TYPE", "Send application/json.");
  }
  next();
};

const parseJson = json();

export function createIndexVersionsRouter(db: Database) {
  const router = Router({ mergeParams: true });

  router.get<KnowledgeBaseParams>("/", async (request, response) => {
    response.set("Cache-Control", "no-store").json(await listIndexVersions(db, request.params));
  });

  router.get<KnowledgeBaseParams>("/candidates", async (request, response) => {
    response.set("Cache-Control", "no-store").json(await listIndexCandidates(db, request.params));
  });

  router.post<KnowledgeBaseParams>("/", requireJson, parseJson, async (request, response) => {
    const { projectId, knowledgeBaseId } = request.params;
    const { ingestionRunIds } = readIndexPublication(request.body);
    const index = await publishIndexVersion(db, { projectId, knowledgeBaseId, ingestionRunIds });
    response.status(index.reused ? 200 : 201).json({
      indexVersionId: index.id,
      knowledgeBaseId: index.knowledgeBaseId,
      embeddingModel: index.embeddingModel,
      dimensions: index.dimensions,
      createdAt: index.createdAt,
      reused: index.reused,
    });
  });

  return router;
}

export function createRetrievalRouter(db: Database, client?: OpenAI) {
  const router = Router({ mergeParams: true });
  const retriever = createRetriever(db, client);

  router.post<ProjectParams>("/search", requireJson, parseJson, async (request, response) => {
    const search = readRetrievalSearch(request.body);
    response.json(await retriever.retrieve({ ...search, projectId: request.params.projectId }));
  });

  return router;
}
