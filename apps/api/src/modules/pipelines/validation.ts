import { z } from "zod";
import { ApiError } from "../../http/errors.ts";
import { resourceId, resourceNameInput } from "../../http/validation.ts";
import { generationSettings, supportedGenerationModel } from "../generation/settings.ts";
import { retrievalOptionsShape } from "../retrieval/validation.ts";

export function readPipelineId(value: string) {
  const result = resourceId.safeParse(value);
  if (!result.success)
    throw new ApiError(400, "INVALID_PIPELINE_ID", "Pipeline ID must be a valid UUID.");
  return result.data;
}

export function readPipelineName(body: unknown) {
  const result = resourceNameInput.safeParse(body);
  if (!result.success)
    throw new ApiError(400, "INVALID_PIPELINE", "Send a JSON object with a valid, nonblank name.");
  return result.data.name;
}

export function readPipelineVersionId(value: string) {
  const result = resourceId.safeParse(value);
  if (!result.success)
    throw new ApiError(
      400,
      "INVALID_PIPELINE_VERSION_ID",
      "Pipeline version ID must be a valid UUID.",
    );
  return result.data;
}

const versionPublication = z.strictObject({
  indexVersionId: resourceId,
  generationModel: supportedGenerationModel.default(generationSettings.model),
  ...retrievalOptionsShape,
});

export function readVersionPublication(body: unknown) {
  const result = versionPublication.safeParse(body);
  if (!result.success) {
    throw new ApiError(
      400,
      "INVALID_PIPELINE_VERSION",
      "Provide an indexVersionId as a UUID. Optional settings are a supported generationModel, an integer topK from 1 to 50, and a minSimilarity from -1 to 1.",
    );
  }
  return result.data;
}
