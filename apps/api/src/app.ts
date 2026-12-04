import { fileURLToPath } from "node:url";
import express from "express";
import type { Database } from "./db/client.ts";
import { handleApiError, routeNotFound } from "./http/errors.ts";
import { logRequest } from "./http/request-logging.ts";
import { createDocumentsRouter } from "./modules/documents/routes.ts";
import { createKnowledgeBasesRouter } from "./modules/knowledge-bases/routes.ts";
import { createProjectsRouter } from "./modules/projects/routes.ts";

const defaultDocumentStorageDirectory = fileURLToPath(
  new URL("../../../.rag-lab/documents/", import.meta.url),
);

export function createApp(
  db: Database,
  documentStorageDirectory = defaultDocumentStorageDirectory,
) {
  const app = express();
  app.use(logRequest);

  app.get("/health", (_request, response) => {
    response.json({ status: "ok" });
  });

  app.use(
    "/projects/:projectId/knowledge-bases/:knowledgeBaseId/documents",
    createDocumentsRouter(db, documentStorageDirectory),
  );
  app.use("/projects/:projectId/knowledge-bases", createKnowledgeBasesRouter(db));
  app.use("/projects", createProjectsRouter(db));
  app.use(routeNotFound);
  app.use(handleApiError);
  return app;
}
