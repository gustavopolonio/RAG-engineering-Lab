import { z } from "zod";
import { ApiError } from "../../http/errors.ts";
import { resourceId } from "../../http/validation.ts";

const batchInput = z.strictObject({
  datasetId: resourceId,
  datasetVersionId: resourceId,
  pipelineId: resourceId,
  pipelineVersionId: resourceId,
});

export function readEvaluationBatchInput(body: unknown) {
  const parsed = batchInput.safeParse(body);
  if (!parsed.success) {
    throw new ApiError(
      400,
      "INVALID_EVALUATION_BATCH",
      "Provide datasetId, datasetVersionId, pipelineId, and pipelineVersionId as UUIDs.",
    );
  }
  return parsed.data;
}
