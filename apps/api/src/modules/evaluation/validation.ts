import { z } from "zod";
import { ApiError } from "../../http/errors.ts";
import { resourceId } from "../../http/validation.ts";

const maxEvaluationConcurrency = 4;

const batchInput = z.strictObject({
  datasetId: resourceId,
  datasetVersionId: resourceId,
  pipelineId: resourceId,
  pipelineVersionId: resourceId,
  concurrency: z.int().min(1).max(maxEvaluationConcurrency).default(maxEvaluationConcurrency),
});

export function readEvaluationBatchInput(body: unknown) {
  const parsed = batchInput.safeParse(body);
  if (!parsed.success) {
    throw new ApiError(
      400,
      "INVALID_EVALUATION_BATCH",
      `Provide datasetId, datasetVersionId, pipelineId, and pipelineVersionId as UUIDs. Optional concurrency must be an integer from 1 to ${maxEvaluationConcurrency}.`,
    );
  }
  return parsed.data;
}

export function readEvaluationRunId(value: string) {
  const result = resourceId.safeParse(value);
  if (!result.success) {
    throw new ApiError(400, "INVALID_EVALUATION_RUN_ID", "Evaluation run ID must be a valid UUID.");
  }
  return result.data;
}
