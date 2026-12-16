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

const storedCaseText = z
  .string()
  .trim()
  .min(1)
  .refine((question) => !question.includes("\u0000") && !/[\uD800-\uDFFF]/u.test(question));

const normalizedId = resourceId.transform((id) => id.toLowerCase());
const expectedRelevantSources = z
  .array(normalizedId)
  .refine((ids) => new Set(ids).size === ids.length)
  .nullish();

const versionPublicationInput = z
  .strictObject({
    baseVersionId: resourceId.optional(),
    cases: z
      .array(
        z.strictObject({
          caseId: normalizedId.optional(),
          question: storedCaseText,
          expectedOutcome: z.enum(["answered", "insufficient_evidence"]).nullish(),
          expectedAnswer: storedCaseText.nullish(),
          expectedRelevantSourceIds: expectedRelevantSources,
        }),
      )
      .optional(),
  })
  .default({});

export function readEvaluationDatasetVersionPublication(body: unknown) {
  const result = versionPublicationInput.safeParse(body);
  if (!result.success) {
    throw new ApiError(
      400,
      "INVALID_EVALUATION_DATASET_VERSION",
      "Cases require nonblank questions. Supported outcomes are answered and insufficient_evidence. Reference answers must be nonblank text. Expected relevant source IDs must be unique document version UUIDs.",
    );
  }
  return result.data;
}

export function readEvaluationTestCaseId(value: string) {
  const result = resourceId.safeParse(value);
  if (!result.success) {
    throw new ApiError(
      400,
      "INVALID_EVALUATION_TEST_CASE_ID",
      "Test case ID must be a valid UUID.",
    );
  }
  return result.data;
}
