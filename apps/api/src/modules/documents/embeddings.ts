import OpenAI from "openai";
import {
  embedOpenAiInputs,
  embeddingDeadlineMs,
  embeddingSettings,
  maxEmbeddingInputTokens,
  type EmbeddingModel,
} from "../../ai/embeddings.ts";
import type { DocumentChunk } from "./chunking.ts";

const maxBatchInputs = 32;
export const maxDocumentChunks = 4096;

export async function embedDocumentChunks(
  documentVersionId: string,
  chunks: readonly DocumentChunk[],
  client?: OpenAI,
  model: EmbeddingModel = embeddingSettings.model,
) {
  if (chunks.length === 0 || chunks.length > maxDocumentChunks) {
    throw new RangeError(`Provide between 1 and ${maxDocumentChunks} chunks for embedding.`);
  }
  for (const { content, tokenCount } of chunks) {
    if (
      content === "" ||
      !Number.isSafeInteger(tokenCount) ||
      tokenCount < 1 ||
      tokenCount > maxEmbeddingInputTokens
    ) {
      throw new RangeError(
        `Each embedding input must contain between 1 and ${maxEmbeddingInputTokens} tokens.`,
      );
    }
  }

  const openai = client ?? new OpenAI({ logLevel: "off" });
  const signal = AbortSignal.timeout(embeddingDeadlineMs);
  const settings = { ...embeddingSettings, model };
  const embeddedChunks: (DocumentChunk & { embedding: number[] })[] = [];
  let inputTokens = 0;

  for (let start = 0; start < chunks.length; start += maxBatchInputs) {
    const batch = chunks.slice(start, start + maxBatchInputs);
    const embedded = await embedOpenAiInputs(
      openai,
      batch.map(({ content }) => content),
      signal,
      settings,
    );
    inputTokens += embedded.inputTokens;
    embeddedChunks.push(
      ...batch.map((chunk, index) => ({ ...chunk, embedding: embedded.vectors[index] })),
    );
  }

  return { documentVersionId, ...settings, inputTokens, chunks: embeddedChunks };
}
