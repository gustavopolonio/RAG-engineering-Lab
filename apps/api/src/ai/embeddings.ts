import type OpenAI from "openai";
import { z } from "zod";

export const embeddingSettings = { model: "text-embedding-3-small", dimensions: 1536 } as const;
export const maxEmbeddingInputTokens = 8191;
export const embeddingDeadlineMs = 30_000;

const embeddingResponse = z.object({
  model: z.literal(embeddingSettings.model),
  usage: z.object({ prompt_tokens: z.int().nonnegative() }),
  data: z.array(
    z.object({
      index: z.int().nonnegative(),
      embedding: z
        .array(z.number())
        .length(embeddingSettings.dimensions)
        .refine((vector) => vector.some((value) => value !== 0)),
    }),
  ),
});

export async function embedOpenAiInputs(client: OpenAI, inputs: string[], signal: AbortSignal) {
  const response = await client.embeddings
    .create(
      { ...embeddingSettings, input: inputs, encoding_format: "float" },
      { signal, maxRetries: 0 },
    )
    .catch((error: unknown) => {
      throw new Error("OpenAI embedding request failed.", { cause: error });
    });

  const parsed = embeddingResponse.safeParse(response);
  if (
    !parsed.success ||
    parsed.data.data.length !== inputs.length ||
    parsed.data.usage.prompt_tokens > inputs.length * maxEmbeddingInputTokens
  ) {
    throw new Error("OpenAI returned an invalid embedding response.");
  }

  const vectors: number[][] = [];
  for (const { index, embedding } of parsed.data.data) {
    if (index >= inputs.length || vectors[index] !== undefined) {
      throw new Error("OpenAI returned an invalid or duplicate embedding index.");
    }
    vectors[index] = embedding;
  }
  return { vectors, inputTokens: parsed.data.usage.prompt_tokens };
}
