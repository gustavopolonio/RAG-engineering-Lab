import { json, Router } from "express";
import type OpenAI from "openai";
import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { createEvaluationBatchService } from "./batch.service.ts";
import { saveEvaluationReview } from "./review.service.ts";
import { getEvaluationRun, listEvaluationRuns } from "./run.service.ts";

export function createEvaluationRouter(db: Database, client?: OpenAI) {
  const router = Router({ mergeParams: true });
  const runEvaluationBatch = createEvaluationBatchService(db, client);

  router.post<{ projectId: string }>("/", json(), async (request, response) => {
    response.set("Cache-Control", "no-store");
    if (!request.is("application/json")) {
      throw new ApiError(415, "INVALID_EVALUATION_CONTENT_TYPE", "Send application/json.");
    }
    response.json(
      await runEvaluationBatch(request.params.projectId, request.body, (runId) => {
        response.set("Evaluation-Run-Id", runId);
      }),
    );
  });

  router.get<{ projectId: string }>("/", async (request, response) => {
    response.set("Cache-Control", "no-store");
    response.json(await listEvaluationRuns(db, request.params.projectId));
  });

  router.get<{ projectId: string; runId: string }>("/:runId", async (request, response) => {
    response.set("Cache-Control", "no-store");
    response.json(await getEvaluationRun(db, request.params.projectId, request.params.runId));
  });

  router.put<{ projectId: string; runId: string; resultId: string; metric: string }>(
    "/:runId/results/:resultId/reviews/:metric",
    json(),
    async (request, response) => {
      response.set("Cache-Control", "no-store");
      if (!request.is("application/json")) {
        throw new ApiError(415, "INVALID_EVALUATION_CONTENT_TYPE", "Send application/json.");
      }
      response.json(await saveEvaluationReview(db, request.params, request.body));
    },
  );

  return router;
}
