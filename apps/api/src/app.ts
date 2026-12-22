import { fileURLToPath } from "node:url";
import express from "express";
import type OpenAI from "openai";
import type { Database } from "./db/client.ts";
import { handleApiError, routeNotFound } from "./http/errors.ts";
import { logRequest } from "./http/request-logging.ts";
import { createDocumentsRouter } from "./modules/documents/routes.ts";
import { createEvaluationDatasetsRouter } from "./modules/evaluation-datasets/routes.ts";
import { createEvaluationRouter } from "./modules/evaluation/routes.ts";
import { createExperimentsRouter } from "./modules/experiments/routes.ts";
import { createGenerationRouter } from "./modules/generation/routes.ts";
import { createKnowledgeBasesRouter } from "./modules/knowledge-bases/routes.ts";
import { createPipelinesRouter } from "./modules/pipelines/routes.ts";
import { createProjectsRouter } from "./modules/projects/routes.ts";
import { createIndexVersionsRouter, createRetrievalRouter } from "./modules/retrieval/routes.ts";

const defaultDocumentStorageDirectory = fileURLToPath(
  new URL("../../../.rag-lab/documents/", import.meta.url),
);

export function createApp(
  db: Database,
  documentStorageDirectory = defaultDocumentStorageDirectory,
  openaiClient?: OpenAI,
) {
  const app = express();
  app.use(logRequest);

  app.get("/health", (_request, response) => {
    response.json({ status: "ok" });
  });

  app.use(
    "/projects/:projectId/knowledge-bases/:knowledgeBaseId/index-versions",
    createIndexVersionsRouter(db),
  );
  app.use("/projects/:projectId/retrieval", createRetrievalRouter(db, openaiClient));
  app.use("/projects/:projectId/generation", createGenerationRouter(db, openaiClient));
  app.use("/projects/:projectId/pipelines", createPipelinesRouter(db, openaiClient));
  app.use("/projects/:projectId/evaluation-datasets", createEvaluationDatasetsRouter(db));
  app.use("/projects/:projectId/evaluations", createEvaluationRouter(db, openaiClient));
  app.use("/projects/:projectId/experiments", createExperimentsRouter(db, openaiClient));
  app.use(
    "/projects/:projectId/knowledge-bases/:knowledgeBaseId/documents",
    createDocumentsRouter(db, documentStorageDirectory, openaiClient),
  );
  app.use("/projects/:projectId/knowledge-bases", createKnowledgeBasesRouter(db));
  app.use("/projects", createProjectsRouter(db));
  app.use(routeNotFound);
  app.use(handleApiError);
  return app;
}
