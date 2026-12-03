import OpenAI from "openai";
import type { DocumentChunk } from "./chunk-document.mts";

export interface EmbeddedChunk extends DocumentChunk {
  embedding: number[];
}

export interface EmbeddingBatch {
  model: string;
  dimensions: number;
  inputTokens: number;
  chunks: EmbeddedChunk[];
}

export const embeddingSettings = { model: "text-embedding-3-small", dimensions: 1536 } as const;

export async function embedChunks(
  chunks: readonly DocumentChunk[],
  client = new OpenAI({ logLevel: "off", timeout: 30_000 }),
): Promise<EmbeddingBatch> {
  if (chunks.length === 0 || chunks.some(({ content }) => content.trim().length === 0)) {
    throw new Error("Provide at least one chunk and ensure all chunks contain text.");
  }

  const response = await client.embeddings
    .create({
      ...embeddingSettings,
      input: chunks.map(({ content }) => content),
      encoding_format: "float",
    })
    .catch((error: unknown) => {
      const status = error instanceof OpenAI.APIError ? error.status : undefined;
      const detail = status === undefined ? "Check connectivity and try again." : `HTTP ${status}.`;
      throw new Error(`OpenAI embedding request failed. ${detail}`, { cause: error });
    });

  const { data, model, usage } = response ?? {};
  if (!Array.isArray(data) || data.length !== chunks.length) {
    throw new Error("OpenAI must return one embedding per chunk.");
  }

  const inputTokens = usage?.prompt_tokens;
  if (
    typeof model !== "string" ||
    model.trim().length === 0 ||
    typeof inputTokens !== "number" ||
    !Number.isSafeInteger(inputTokens) ||
    inputTokens < 0
  ) {
    throw new Error("OpenAI returned invalid embedding model or token usage metadata.");
  }

  const embeddedChunks = new Array<EmbeddedChunk>(chunks.length);
  for (const row of data) {
    const index = row?.index;
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= chunks.length ||
      embeddedChunks[index] !== undefined
    ) {
      throw new Error("OpenAI returned an invalid or duplicate embedding index.");
    }
    if (
      !Array.isArray(row.embedding) ||
      row.embedding.length !== embeddingSettings.dimensions ||
      !row.embedding.every(Number.isFinite)
    ) {
      throw new Error(`OpenAI returned an invalid embedding for chunk ${index}.`);
    }

    embeddedChunks[index] = { ...chunks[index], embedding: row.embedding };
  }

  return {
    model,
    dimensions: embeddingSettings.dimensions,
    inputTokens,
    chunks: embeddedChunks,
  };
}
