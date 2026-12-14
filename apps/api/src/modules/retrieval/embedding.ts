import { countTokens } from "gpt-tokenizer/encoding/cl100k_base";
import OpenAI from "openai";
import {
  embedOpenAiInputs,
  embeddingDeadlineMs,
  embeddingSettings,
  maxEmbeddingInputTokens,
  type EmbeddingSettings,
} from "../../ai/embeddings.ts";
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
) {
  validateEmbeddingQuery(query);
  const openai = client ?? new OpenAI({ logLevel: "off" });
  const { vectors, inputTokens } = await embedOpenAiInputs(
    openai,
    [query],
    AbortSignal.timeout(embeddingDeadlineMs),
    settings,
  );
  return { ...settings, inputTokens, embedding: vectors[0] };
}
