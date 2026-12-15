import { z } from "zod";
import { ApiError } from "../../http/errors.ts";
import { resourceId, resourceNameInput } from "../../http/validation.ts";
import { generationSettings, supportedGenerationModel } from "../generation/settings.ts";
import { retrievalOptionsShape, retrievalQuery } from "../retrieval/validation.ts";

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

export function readPipelineRunId(value: string) {
  const result = resourceId.safeParse(value);
  if (!result.success) {
    throw new ApiError(400, "INVALID_PIPELINE_RUN_ID", "Pipeline run ID must be a valid UUID.");
  }
  return result.data;
}

export const savedRetrievalDetails = z.object({
  matches: z.array(
    z.object({
      chunkId: resourceId,
      documentVersionId: resourceId,
      similarity: z.number(),
    }),
  ),
});

const savedCitation = z.object({
  sourceId: z.string().regex(/^S[1-9]\d*$/),
  chunkId: resourceId,
  documentVersionId: resourceId,
  filename: z.string(),
  startByte: z.int().nonnegative(),
  endByte: z.int().nonnegative(),
});

export const savedContextDetails = z.object({
  sources: z.array(savedCitation.extend({ content: z.string() })),
});

const savedGenerationTelemetry = z.object({
  model: z.string().min(1),
  inputTokens: z.int().nonnegative().optional(),
  outputTokens: z.int().nonnegative().optional(),
  latencyMs: z.int().nonnegative().optional(),
  estimatedCost: z
    .object({
      amount: z.number().nonnegative(),
      currency: z.string().regex(/^[A-Z]{3}$/),
      pricingVersion: z.string().min(1),
    })
    .optional(),
});

export const savedGenerationDetails = z.object({
  generation: z
    .object({
      status: z.enum(["answered", "insufficient_evidence"]),
      answer: z.string().refine((text) => text.trim().length > 0),
      citations: z.array(savedCitation),
      telemetry: savedGenerationTelemetry.optional().catch(undefined),
    })
    .refine(({ status, citations }) => status !== "answered" || citations.length > 0),
});

const maxPromptInstructionLength = 4_000;
// In Unicode mode, the range matches only unpaired surrogates, which PostgreSQL rejects.
function isStorableText(text: string) {
  return !text.includes("\u0000") && !/[\uD800-\uDFFF]/u.test(text);
}

const promptInstructions = z
  .string()
  .max(maxPromptInstructionLength)
  .refine((text) => text.trim().length > 0)
  .refine(isStorableText);

const versionPublication = z.strictObject({
  indexVersionId: resourceId,
  generationModel: supportedGenerationModel.default(generationSettings.model),
  ...retrievalOptionsShape,
  promptInstructions: promptInstructions.optional(),
});

export function readVersionPublication(body: unknown) {
  const result = versionPublication.safeParse(body);
  if (!result.success) {
    throw new ApiError(
      400,
      "INVALID_PIPELINE_VERSION",
      `Provide an indexVersionId as a UUID. Optional settings are a supported generationModel, an integer topK from 1 to 50, a minSimilarity from -1 to 1, and nonblank promptInstructions of up to ${maxPromptInstructionLength} UTF-16 code units without null characters or unpaired surrogates.`,
    );
  }
  return result.data;
}

const pipelineRunInput = z.strictObject({ query: retrievalQuery.refine(isStorableText) });
export const savedRetrievalConfiguration = z.object({
  retrieval: z.object(retrievalOptionsShape),
});
const executablePipelineConfiguration = z.object({
  ...savedRetrievalConfiguration.shape,
  generation: z.object({
    model: supportedGenerationModel,
    maxOutputTokens: z.int().positive(),
    maxContextTokens: z.int().positive(),
  }),
  prompt: z.object({
    id: z.string().min(1),
    version: z.int().positive(),
    instructions: z.string().refine((text) => text.trim().length > 0),
    customInstructions: promptInstructions.optional(),
  }),
});

export function readPipelineRunInput(body: unknown) {
  const parsed = pipelineRunInput.safeParse(body);
  if (!parsed.success) {
    throw new ApiError(400, "INVALID_PIPELINE_RUN", "Provide a nonblank query with valid text.");
  }
  return parsed.data;
}

export function readExecutablePipelineConfiguration(configuration: unknown) {
  const parsed = executablePipelineConfiguration.safeParse(configuration);
  if (!parsed.success) {
    throw new ApiError(
      409,
      "PIPELINE_VERSION_CONFIGURATION_INVALID",
      "This pipeline version has an unsupported configuration. Publish a new version.",
    );
  }
  return parsed.data;
}
