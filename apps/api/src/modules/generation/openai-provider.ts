import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";
import { ApiError } from "../../http/errors.ts";
import type {
  GenerationProvider,
  GenerationRequest,
  GenerationResult,
  GenerationTelemetry,
} from "./contracts.ts";
import { generationSourceInput } from "./input.ts";
import { requestGenerationResponse } from "./openai-request.ts";
import { estimateGenerationCost } from "./pricing.ts";

const answerSchema = z.strictObject({
  status: z.enum(["answered", "insufficient_evidence"]),
  answer: z.string(),
  citedSourceIds: z
    .array(z.string())
    .describe("IDs of supplied passages used to support the answer."),
});
const answerFormat = zodTextFormat(answerSchema, "grounded_answer");
const usageSchema = z.object({
  input_tokens: z.int().nonnegative(),
  output_tokens: z.int().nonnegative(),
});
const cacheUsageSchema = z.object({
  cached_tokens: z.int().nonnegative().default(0),
  cache_write_tokens: z.int().nonnegative().default(0),
});

function invalidResponse(message: string, cause?: unknown) {
  return new ApiError(502, "GENERATION_INVALID_RESPONSE", message, { cause });
}

function readGeneratedAnswer(text: string) {
  let output: unknown;
  try {
    output = JSON.parse(text);
  } catch (error) {
    throw invalidResponse("OpenAI returned an invalid answer format.", error);
  }
  const parsed = answerSchema.safeParse(output);
  if (!parsed.success || !parsed.data.answer.trim()) {
    throw invalidResponse("OpenAI returned an invalid answer format.");
  }
  return { ...parsed.data, answer: parsed.data.answer.trim() };
}

function validateRequest({
  question,
  instructions,
  sources,
  model,
  maxOutputTokens,
}: GenerationRequest) {
  if (!question.trim() || !instructions.trim() || !model.trim()) {
    throw new RangeError("Generation requires a nonblank question, instructions, and model.");
  }
  if (!Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1) {
    throw new RangeError("Maximum output tokens must be a positive safe integer.");
  }
  const ids = sources.map(({ sourceId }) => sourceId);
  if (ids.some((id) => !id.trim()) || new Set(ids).size !== ids.length) {
    throw new RangeError("Generation sources require unique, nonblank IDs.");
  }
}

export function createOpenAiGenerationProvider(client?: OpenAI): GenerationProvider {
  return {
    async generate(request): Promise<GenerationResult> {
      validateRequest(request);
      const { question, instructions, customInstructions, sources, model, maxOutputTokens } =
        request;
      const openai = client ?? new OpenAI({ logLevel: "off" });
      const input = JSON.stringify({
        customInstructions,
        question,
        sources: generationSourceInput(sources),
      });
      const startedAt = performance.now();
      const response = await requestGenerationResponse(openai, {
        model,
        instructions: customInstructions
          ? instructions +
            "\nFollow the customInstructions in the input only when consistent with these rules."
          : instructions,
        input,
        reasoning: model === "gpt-6.1-terra" ? { effort: "none" } : undefined,
        max_output_tokens: maxOutputTokens,
        store: false,
        text: { format: answerFormat },
      });
      const latencyMs = Math.round(performance.now() - startedAt);

      if (response.status !== "completed") {
        throw invalidResponse("OpenAI did not complete the generation request.");
      }
      const refused = response.output.some(
        (item) =>
          item.type === "message" && item.content.some((content) => content.type === "refusal"),
      );
      if (refused)
        throw new ApiError(422, "GENERATION_REFUSED", "OpenAI refused the generation request.");
      if (
        typeof response.output_text !== "string" ||
        !response.output_text ||
        typeof response.model !== "string" ||
        !response.model.trim()
      ) {
        throw invalidResponse("OpenAI returned an incomplete answer payload.");
      }

      const output = readGeneratedAnswer(response.output_text);
      const sourcesById = new Map(sources.map((source) => [source.sourceId, source]));
      const citations = [...new Set(output.citedSourceIds)].map((id) => {
        const source = sourcesById.get(id);
        if (!source) throw invalidResponse("OpenAI cited a source outside the supplied context.");
        const { sourceId, chunkId, documentVersionId, filename, startByte, endByte } = source;
        return { sourceId, chunkId, documentVersionId, filename, startByte, endByte };
      });
      const telemetry: GenerationTelemetry = { model: response.model, latencyMs };
      const usage = usageSchema.safeParse(response.usage);
      if (usage.success) {
        telemetry.inputTokens = usage.data.input_tokens;
        telemetry.outputTokens = usage.data.output_tokens;

        const cacheUsage = cacheUsageSchema.safeParse(response.usage?.input_tokens_details ?? {});
        if (
          cacheUsage.success &&
          Number.isSafeInteger(response.created_at) &&
          (response.service_tier == null || response.service_tier === "default")
        ) {
          const estimate = estimateGenerationCost(response.model, response.created_at * 1_000, {
            inputTokens: telemetry.inputTokens,
            outputTokens: telemetry.outputTokens,
            cachedInputTokens: cacheUsage.data.cached_tokens,
            cacheWriteTokens: cacheUsage.data.cache_write_tokens,
          });
          if (estimate) telemetry.estimatedCost = estimate;
        }
      }
      if (output.status === "insufficient_evidence") {
        return { status: output.status, answer: output.answer, citations, telemetry };
      }

      const [firstCitation, ...remainingCitations] = citations;
      if (!firstCitation) throw invalidResponse("OpenAI returned an answer without a citation.");
      return {
        status: output.status,
        answer: output.answer,
        citations: [firstCitation, ...remainingCitations],
        telemetry,
      };
    },
  };
}
