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
const caseTags = z
  .array(storedCaseText)
  .refine((tags) => new Set(tags.map((tag) => tag.toLowerCase())).size === tags.length);

export const caseScoringConfig = z.union([
  z.strictObject({
    method: z.literal("deterministic"),
    rule: z.literal("exact_match"),
    caseSensitive: z.boolean().default(true),
  }),
  z.strictObject({
    method: z.literal("deterministic"),
    rule: z.literal("outcome_match"),
  }),
  z.strictObject({
    method: z.literal("llm_judge"),
    rubric: storedCaseText,
  }),
]);

export type CaseScoringConfig = z.output<typeof caseScoringConfig>;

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
          category: storedCaseText.nullish(),
          tags: caseTags.optional(),
          scoringConfig: caseScoringConfig.nullish(),
          safetyConstraint: storedCaseText.nullish(),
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
      "Provide valid cases with nonblank questions, supported expectations, unique source IDs and tags, supported scoring configurations, and nonblank safety constraints.",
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
