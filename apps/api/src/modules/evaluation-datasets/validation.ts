import { z } from "zod";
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

export function readEvaluationDatasetVersionId(value: string) {
  const result = resourceId.safeParse(value);
  if (!result.success) {
    throw new ApiError(
      400,
      "INVALID_EVALUATION_DATASET_VERSION_ID",
      "Evaluation dataset version ID must be a valid UUID.",
    );
  }
  return result.data;
}

const versionPublicationInput = z.strictObject({}).optional();

export function validateEvaluationDatasetVersionPublication(body: unknown) {
  if (!versionPublicationInput.safeParse(body).success) {
    throw new ApiError(
      400,
      "INVALID_EVALUATION_DATASET_VERSION",
      "Send an empty JSON object to publish a dataset version.",
    );
  }
}
