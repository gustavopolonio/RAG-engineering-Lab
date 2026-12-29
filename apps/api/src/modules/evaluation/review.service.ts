import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { readProjectId } from "../projects/validation.ts";
import { findResultForReview, upsertReview } from "./review.queries.ts";
import { lockEvaluationRun } from "./run.queries.ts";
import { readEvaluationRunId, readReviewInput } from "./validation.ts";

export function saveEvaluationReview(
  db: Database,
  params: { projectId: string; runId: string; resultId: string; metric: string },
  body: unknown,
) {
  const projectId = readProjectId(params.projectId).toLowerCase();
  const runId = readEvaluationRunId(params.runId);
  const review = readReviewInput(params.resultId, params.metric, body);
  return db.transaction(async (tx) => {
    // Redaction locks this same run before clearing its evidence and reviews.
    const run = await lockEvaluationRun(tx, runId);
    const result =
      run?.projectId === projectId
        ? await findResultForReview(tx, run.id, review.evaluationResultId)
        : undefined;
    if (!result)
      throw new ApiError(404, "EVALUATION_RESULT_NOT_FOUND", "Evaluation result not found.");
    const metric = result.metrics?.[review.metric];
    if (
      run.redactedAt ||
      result.status !== "completed" ||
      metric?.status !== "scored" ||
      metric.method !== "llm_judge"
    ) {
      throw new ApiError(
        409,
        "EVALUATION_REVIEW_UNAVAILABLE",
        "Only saved, scored LLM judgments can be reviewed.",
      );
    }
    return upsertReview(tx, review);
  });
}
