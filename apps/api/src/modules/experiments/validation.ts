import { z } from "zod";
import { ApiError } from "../../http/errors.ts";
import { resourceId, resourceNameInput } from "../../http/validation.ts";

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

export type ExperimentInput = z.output<typeof experimentInput>;
export type ExperimentUpdate = z.output<typeof experimentUpdate>;

export function readExperimentId(value: string) {
  const result = resourceId.safeParse(value);
  if (!result.success) {
    throw new ApiError(400, "INVALID_EXPERIMENT_ID", "Experiment ID must be a valid UUID.");
  }
  return result.data;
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
