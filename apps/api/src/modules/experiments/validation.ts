import { z } from "zod";
import { ApiError } from "../../http/errors.ts";
import { resourceId, resourceNameInput } from "../../http/validation.ts";
import { evaluationOptions } from "../evaluation/validation.ts";

const experimentText = resourceNameInput.shape.name.refine(
  (value) => !/[\uD800-\uDFFF]/u.test(value),
);
const experimentInput = z.strictObject({
  name: experimentText,
  description: experimentText.nullable().optional(),
});
const experimentUpdate = experimentInput
  .partial()
  .refine(({ name, description }) => name !== undefined || description !== undefined);

const pipelineSelection = z.strictObject({
  pipelineVersionIds: z
    .array(resourceId.transform((id) => id.toLowerCase()))
    .refine((ids) => new Set(ids).size === ids.length),
});

const datasetSelection = z.strictObject({
  datasetVersionId: resourceId.transform((id) => id.toLowerCase()).nullable(),
});

const experimentExecution = z.strictObject(evaluationOptions);

export type ExperimentInput = z.output<typeof experimentInput>;
export type ExperimentUpdate = z.output<typeof experimentUpdate>;

export function readExperimentId(value: string) {
  const result = resourceId.safeParse(value);
  if (!result.success) {
    throw new ApiError(400, "INVALID_EXPERIMENT_ID", "Experiment ID must be a valid UUID.");
  }
  return result.data;
}

export function readExperimentExecutionId(value: string) {
  const result = resourceId.safeParse(value);
  if (!result.success) {
    throw new ApiError(
      400,
      "INVALID_EXPERIMENT_EXECUTION_ID",
      "Experiment execution ID must be a valid UUID.",
    );
  }
  return result.data.toLowerCase();
}

export function readComparisonBaselineRunId(value: unknown) {
  const result = resourceId.safeParse(value);
  if (!result.success) {
    throw new ApiError(
      400,
      "INVALID_EXPERIMENT_BASELINE_RUN_ID",
      "Provide baselineRunId as an evaluation run UUID.",
    );
  }
  return result.data.toLowerCase();
}

export function readExperimentExportQuery(query: unknown) {
  const result = z
    .strictObject({ format: z.enum(["json", "csv"]), baselineRunId: resourceId })
    .safeParse(query);
  if (!result.success) {
    throw new ApiError(
      400,
      "INVALID_EXPERIMENT_EXPORT",
      "Provide format as json or csv and baselineRunId as an evaluation run UUID.",
    );
  }
  return { format: result.data.format, baselineRunId: result.data.baselineRunId.toLowerCase() };
}

export function readExperimentInput(body: unknown) {
  const result = experimentInput.safeParse(body);
  if (!result.success) {
    throw new ApiError(
      400,
      "INVALID_EXPERIMENT",
      "Send a valid, nonblank name and an optional nonblank description or null.",
    );
  }
  return result.data;
}

export function readExperimentUpdate(body: unknown) {
  const result = experimentUpdate.safeParse(body);
  if (!result.success) {
    throw new ApiError(
      400,
      "INVALID_EXPERIMENT",
      "Send at least one valid name or description field. Use null to clear the description.",
    );
  }
  return result.data;
}

export function readExperimentPipelineVersionIds(body: unknown) {
  const result = pipelineSelection.safeParse(body);
  if (!result.success) {
    throw new ApiError(
      400,
      "INVALID_EXPERIMENT_PIPELINE_VERSIONS",
      "Provide pipelineVersionIds as an array of distinct pipeline version UUIDs.",
    );
  }
  return result.data.pipelineVersionIds;
}

export function readExperimentDatasetVersionId(body: unknown) {
  const result = datasetSelection.safeParse(body);
  if (!result.success) {
    throw new ApiError(
      400,
      "INVALID_EXPERIMENT_DATASET_VERSION",
      "Provide datasetVersionId as a UUID or null.",
    );
  }
  return result.data.datasetVersionId;
}

export function readExperimentExecutionInput(body: unknown) {
  const result = experimentExecution.safeParse(body);
  if (!result.success) {
    throw new ApiError(
      400,
      "INVALID_EXPERIMENT_EXECUTION",
      "Optional concurrency must be an integer from 1 to 4 and judgeModel must be supported.",
    );
  }
  return result.data;
}
