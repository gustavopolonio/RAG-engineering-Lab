import type OpenAI from "openai";
import { z } from "zod";

export const embeddingSettings = { model: "text-embedding-3-small", dimensions: 1536 } as const;
export const supportedEmbeddingModel = z.enum([embeddingSettings.model, "text-embedding-3-large"]);
export type EmbeddingModel = z.infer<typeof supportedEmbeddingModel>;
export type EmbeddingSettings = {
  model: EmbeddingModel;
  dimensions: typeof embeddingSettings.dimensions;
};
export const maxEmbeddingInputTokens = 8191;
export const embeddingDeadlineMs = 30_000;

const embeddingResponse = z.object({
  model: z.string(),
  usage: z.object({ prompt_tokens: z.int().nonnegative() }),
  data: z.array(
    z.object({
      index: z.int().nonnegative(),
      embedding: z.array(z.number()),
    }),
  ),
});

export async function embedOpenAiInputs(
  client: OpenAI,
  inputs: string[],
  signal: AbortSignal,
  settings: EmbeddingSettings,
) {
  const response = await client.embeddings
    .create({ ...settings, input: inputs, encoding_format: "float" }, { signal, maxRetries: 0 })
    .catch((error: unknown) => {
      throw new Error("OpenAI embedding request failed.", { cause: error });
    });

  const parsed = embeddingResponse.safeParse(response);
  if (
    !parsed.success ||
    parsed.data.model !== settings.model ||
    parsed.data.data.length !== inputs.length ||
    parsed.data.usage.prompt_tokens > inputs.length * maxEmbeddingInputTokens
  ) {
    throw new Error("OpenAI returned an invalid embedding response.");
  }

  const vectors: number[][] = [];
  for (const { index, embedding } of parsed.data.data) {
    if (embedding.length !== settings.dimensions || !embedding.some((value) => value !== 0)) {
      throw new Error("OpenAI returned an invalid embedding response.");
    }
    if (index >= inputs.length || vectors[index] !== undefined) {
      throw new Error("OpenAI returned an invalid or duplicate embedding index.");
    }
    vectors[index] = embedding;
  }
  return { vectors, inputTokens: parsed.data.usage.prompt_tokens };
}
