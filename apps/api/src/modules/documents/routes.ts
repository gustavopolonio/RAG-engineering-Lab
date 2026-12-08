import { json, Router } from "express";
import type OpenAI from "openai";
import type { Database } from "../../db/client.ts";
import { deleteDocument, deleteDocumentVersion } from "./deletion.service.ts";
import { createDocumentIngestionService, listDocumentIngestionRuns } from "./ingestion.service.ts";
import { inspectIngestionRunChunks, inspectOriginalDocument } from "./inspection.service.ts";
import { parseDocumentUpload } from "./multipart.ts";
import { listKnowledgeBaseDocuments, requireDocumentScope } from "./service.ts";
import { streamDocumentChanges } from "./stream.ts";
import { uploadDocument } from "./upload.service.ts";
import type { DocumentScope } from "./validation.ts";

type IngestionParams = DocumentScope & { documentVersionId: string };
type DocumentParams = DocumentScope & { documentId: string };
type DocumentVersionParams = DocumentParams & { documentVersionId: string };
const parseJson = json();

export function createDocumentsRouter(db: Database, storageDirectory: string, client?: OpenAI) {
  const router = Router({ mergeParams: true });
  const startDocumentIngestion = createDocumentIngestionService(db, storageDirectory, client);

  router.get<DocumentScope>("/events", async (request, response) => {
    const { knowledgeBaseId } = await requireDocumentScope(db, request.params);
    streamDocumentChanges(response, knowledgeBaseId);
  });

  router.get<DocumentScope>("/", async (request, response) => {
    const documents = await listKnowledgeBaseDocuments(db, request.params);
    response.set("Cache-Control", "no-store").json(documents);
  });

  router.post<DocumentScope>("/", async (request, response) => {
    const uploaded = await uploadDocument(db, storageDirectory, request.params, () =>
      parseDocumentUpload(request, response),
    );
    response.status(uploaded.duplicate ? 200 : 201).json(uploaded);
  });

  router.post<IngestionParams>(
    "/:documentVersionId/ingestion-runs",
    parseJson,
    async (request, response) => {
      const acceptsBody =
        request.is("application/json") !== false || request.get("content-length") === "0";
      const run = await startDocumentIngestion(request.params, request.body, acceptsBody);
      response.status(201).json(run);
    },
  );

  router.get<IngestionParams>("/:documentVersionId/ingestion-runs", async (request, response) => {
    const status = await listDocumentIngestionRuns(db, request.params);
    response.set("Cache-Control", "no-store").json(status);
  });

  router.get<IngestionParams>("/:documentVersionId/content", async (request, response) => {
    const content = await inspectOriginalDocument(db, storageDirectory, request.params);
    response.set("Cache-Control", "no-store").json(content);
  });

  router.get<IngestionParams & { runId: string }>(
    "/:documentVersionId/ingestion-runs/:runId/chunks",
    async (request, response) => {
      const chunks = await inspectIngestionRunChunks(db, request.params, request.query.offset);
      response.set("Cache-Control", "no-store").json(chunks);
    },
  );

  router.delete<DocumentParams>("/:documentId", async (request, response) => {
    await deleteDocument(db, storageDirectory, request.params);
    response.status(204).end();
  });

  router.delete<DocumentVersionParams>(
    "/:documentId/versions/:documentVersionId",
    async (request, response) => {
      await deleteDocumentVersion(db, storageDirectory, request.params);
      response.status(204).end();
    },
  );

  return router;
}
