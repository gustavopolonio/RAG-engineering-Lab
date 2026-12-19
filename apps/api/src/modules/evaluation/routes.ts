import { json, Router } from "express";
import type OpenAI from "openai";
import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { createEvaluationBatchService } from "./batch.service.ts";

export function createEvaluationRouter(db: Database, client?: OpenAI) {
  const router = Router({ mergeParams: true });
  const runEvaluationBatch = createEvaluationBatchService(db, client);

  router.post<{ projectId: string }>("/", json(), async (request, response) => {
    response.set("Cache-Control", "no-store");
    if (!request.is("application/json")) {
      throw new ApiError(415, "INVALID_EVALUATION_CONTENT_TYPE", "Send application/json.");
    }
    response.json(await runEvaluationBatch(request.params.projectId, request.body));
  });

  return router;
}
