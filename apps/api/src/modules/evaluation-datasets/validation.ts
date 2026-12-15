import { ApiError } from "../../http/errors.ts";
import { resourceId, resourceNameInput } from "../../http/validation.ts";

export function readEvaluationDatasetId(value: string) {
  const result = resourceId.safeParse(value);
  if (!result.success) {
    throw new ApiError(
      400,
      "INVALID_EVALUATION_DATASET_ID",
      "Evaluation dataset ID must be a valid UUID.",
    );
  }
  return result.data;
}

export function readEvaluationDatasetName(body: unknown) {
  const result = resourceNameInput.safeParse(body);
  if (!result.success) {
    throw new ApiError(
      400,
      "INVALID_EVALUATION_DATASET",
      "Send a JSON object with a valid, nonblank name.",
    );
  }
  return result.data.name;
}
