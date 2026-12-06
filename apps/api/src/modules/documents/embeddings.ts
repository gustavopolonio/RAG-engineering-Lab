import OpenAI from "openai";
import { z } from "zod";
import type { DocumentChunk } from "./chunking.ts";

export const embeddingSettings = { model: "text-embedding-3-small", dimensions: 1536 } as const;
const maxInputTokens = 8191;
const maxBatchInputs = 32;
export const maxDocumentChunks = 4096;
const embeddingDeadlineMs = 30_000;

const embeddingResponse = z.object({
  model: z.literal(embeddingSettings.model),
  usage: z.object({
    prompt_tokens: z
      .int()
      .nonnegative()
      .max(maxBatchInputs * maxInputTokens),
  }),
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

function matchEmbeddings(response: unknown, chunks: readonly DocumentChunk[]) {
  const parsed = embeddingResponse.safeParse(response);
  if (!parsed.success || parsed.data.data.length !== chunks.length) {
    throw new Error("OpenAI returned an invalid embedding response.");
  }

  const vectors: number[][] = [];
  for (const { index, embedding } of parsed.data.data) {
    if (index >= chunks.length || vectors[index] !== undefined) {
      throw new Error("OpenAI returned an invalid or duplicate embedding index.");
    }
    vectors[index] = embedding;
  }

  return {
    inputTokens: parsed.data.usage.prompt_tokens,
    chunks: chunks.map((chunk, index) => ({ ...chunk, embedding: vectors[index] })),
  };
}

export async function embedDocumentChunks(
  documentVersionId: string,
  chunks: readonly DocumentChunk[],
  client?: OpenAI,
) {
  if (chunks.length === 0 || chunks.length > maxDocumentChunks) {
    throw new RangeError(`Provide between 1 and ${maxDocumentChunks} chunks for embedding.`);
  }
  for (const { content, tokenCount } of chunks) {
    if (
      content === "" ||
      !Number.isSafeInteger(tokenCount) ||
      tokenCount < 1 ||
      tokenCount > maxInputTokens
    ) {
      throw new RangeError(
        `Each embedding input must contain between 1 and ${maxInputTokens} tokens.`,
      );
    }
  }

  const openai = client ?? new OpenAI({ logLevel: "off" });
  const signal = AbortSignal.timeout(embeddingDeadlineMs);
  const embeddedChunks: (DocumentChunk & { embedding: number[] })[] = [];
  let inputTokens = 0;

  for (let start = 0; start < chunks.length; start += maxBatchInputs) {
    const batch = chunks.slice(start, start + maxBatchInputs);
    const response = await openai.embeddings
      .create(
        {
          ...embeddingSettings,
          input: batch.map(({ content }) => content),
          encoding_format: "float",
        },
        { signal, maxRetries: 0 },
      )
      .catch((error: unknown) => {
        throw new Error("OpenAI embedding request failed.", { cause: error });
      });
    const embedded = matchEmbeddings(response, batch);
    inputTokens += embedded.inputTokens;
    embeddedChunks.push(...embedded.chunks);
  }

  return { documentVersionId, ...embeddingSettings, inputTokens, chunks: embeddedChunks };
}
