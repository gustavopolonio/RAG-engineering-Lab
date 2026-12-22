import { z } from "zod";
import { ApiError } from "../../http/errors.ts";
import { resourceId } from "../../http/validation.ts";
import { judgeSettings, supportedJudgeModel } from "./judge-settings.ts";

const maxEvaluationConcurrency = 4;

export const evaluationOptions = {
  concurrency: z.int().min(1).max(maxEvaluationConcurrency).default(maxEvaluationConcurrency),
  judgeModel: supportedJudgeModel.default(judgeSettings.model),
};

const batchInput = z.strictObject({
  datasetId: resourceId,
  datasetVersionId: resourceId,
  pipelineId: resourceId,
  pipelineVersionId: resourceId,
  ...evaluationOptions,
});

export function readEvaluationBatchInput(body: unknown) {
  const parsed = batchInput.safeParse(body);
  if (!parsed.success) {
    throw new ApiError(
      400,
      "INVALID_EVALUATION_BATCH",
      `Provide datasetId, datasetVersionId, pipelineId, and pipelineVersionId as UUIDs. Optional concurrency must be an integer from 1 to ${maxEvaluationConcurrency} and judgeModel must be supported.`,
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
