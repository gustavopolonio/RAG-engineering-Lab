import type OpenAI from "openai";
import { z } from "zod";
import { estimateTextCost, type CostEstimate } from "./pricing.ts";

export type ProviderTelemetry = {
  model: string;
  latencyMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  estimatedCost?: CostEstimate;
};

export type ProviderCall = {
  status: "completed" | "failed";
  telemetry: ProviderTelemetry;
};

export type RecordProviderCall = (call: ProviderCall) => void;

const usageSchema = z.object({
  input_tokens: z.int().nonnegative(),
  output_tokens: z.int().nonnegative(),
});
const cacheUsageSchema = z.object({
  cached_tokens: z.int().nonnegative().default(0),
  cache_write_tokens: z.int().nonnegative().default(0),
});

export function readOpenAiTextTelemetry(
  response: Pick<OpenAI.Responses.Response, "model" | "usage" | "created_at" | "service_tier">,
  latencyMs: number,
  requestedModel: string,
): ProviderTelemetry {
  const modelReported = typeof response.model === "string" && !!response.model.trim();
  const telemetry: ProviderTelemetry = {
    model: modelReported ? response.model : requestedModel,
    latencyMs,
  };
  const usage = usageSchema.safeParse(response.usage);
  if (!usage.success) return telemetry;

  telemetry.inputTokens = usage.data.input_tokens;
  telemetry.outputTokens = usage.data.output_tokens;
  const cacheUsage = cacheUsageSchema.safeParse(response.usage?.input_tokens_details ?? {});
  if (
    modelReported &&
    cacheUsage.success &&
    Number.isSafeInteger(response.created_at) &&
    (response.service_tier == null || response.service_tier === "default")
  ) {
    const estimate = estimateTextCost(response.model, response.created_at * 1_000, {
      inputTokens: telemetry.inputTokens,
      outputTokens: telemetry.outputTokens,
      cachedInputTokens: cacheUsage.data.cached_tokens,
      cacheWriteTokens: cacheUsage.data.cache_write_tokens,
    });
    if (estimate) telemetry.estimatedCost = estimate;
  }
  return telemetry;
}
