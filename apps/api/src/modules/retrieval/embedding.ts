import { countTokens } from "gpt-tokenizer/encoding/cl100k_base";
import OpenAI from "openai";
import {
  embedOpenAiInputs,
  embeddingDeadlineMs,
  embeddingSettings,
  maxEmbeddingInputTokens,
  type EmbeddingSettings,
} from "../../ai/embeddings.ts";
import { estimateEmbeddingCost } from "../../ai/pricing.ts";
import type { RecordProviderCall } from "../../ai/telemetry.ts";
import { ApiError } from "../../http/errors.ts";

export function validateEmbeddingQuery(query: string) {
  if (!query.trim()) {
    throw new ApiError(400, "INVALID_RETRIEVAL_QUERY", "Enter a nonblank search query.");
  }
  if (countTokens(query, { disallowedSpecial: new Set() }) > maxEmbeddingInputTokens) {
    throw new ApiError(
      400,
      "INVALID_RETRIEVAL_QUERY",
      `Search queries are limited to ${maxEmbeddingInputTokens} tokens.`,
    );
  }
}

export async function embedQuery(
  query: string,
  client?: OpenAI,
  settings: EmbeddingSettings = embeddingSettings,
  recordCall?: RecordProviderCall,
) {
  validateEmbeddingQuery(query);
  const openai = client ?? new OpenAI({ logLevel: "off" });
  const startedAt = performance.now();
  const { vectors, inputTokens } = await embedOpenAiInputs(
    openai,
    [query],
    AbortSignal.timeout(embeddingDeadlineMs),
    settings,
  ).catch((error: unknown) => {
    recordCall?.({
      status: "failed",
      telemetry: { model: settings.model, latencyMs: Math.round(performance.now() - startedAt) },
    });
    throw error;
  });
  if (recordCall) {
    const estimatedCost = estimateEmbeddingCost(settings.model, Date.now(), inputTokens);
    recordCall({
      status: "completed",
      telemetry: {
        model: settings.model,
        inputTokens,
        outputTokens: 0,
        latencyMs: Math.round(performance.now() - startedAt),
        ...(estimatedCost && { estimatedCost }),
      },
    });
  }
  return { ...settings, inputTokens, embedding: vectors[0] };
}
