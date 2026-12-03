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
  client?: OpenAI,
): Promise<EmbeddingBatch> {
  const { vectors, ...batch } = await embedTexts(chunks.map(({ content }) => content), client);
  return {
    ...batch,
    chunks: chunks.map((chunk, index) => ({ ...chunk, embedding: vectors[index] })),
  };
}

export async function embedTexts(texts: readonly string[], client?: OpenAI) {
  if (texts.length === 0 || texts.some((text) => text.trim().length === 0)) {
    throw new Error("Provide at least one input and ensure every input contains text.");
  }

  const openai = client ?? new OpenAI({ logLevel: "off", timeout: 30_000 });
  const response = await openai.embeddings
    .create({
      ...embeddingSettings,
      input: [...texts],
      encoding_format: "float",
    })
    .catch((error: unknown) => {
      const status = error instanceof OpenAI.APIError ? error.status : undefined;
      const detail = status === undefined ? "Check connectivity and try again." : `HTTP ${status}.`;
      throw new Error(`OpenAI embedding request failed. ${detail}`, { cause: error });
    });

  const { data, model, usage } = response ?? {};
  if (!Array.isArray(data) || data.length !== texts.length) {
    throw new Error("OpenAI must return one embedding per input.");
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

  const vectors = new Array<number[]>(texts.length);
  for (const row of data) {
    const index = row?.index;
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= texts.length ||
      vectors[index] !== undefined
    ) {
      throw new Error("OpenAI returned an invalid or duplicate embedding index.");
    }
    if (
      !Array.isArray(row.embedding) ||
      row.embedding.length !== embeddingSettings.dimensions ||
      !row.embedding.every(Number.isFinite) ||
      !row.embedding.some((value) => value !== 0)
    ) {
      throw new Error(`OpenAI returned an invalid embedding for input ${index}.`);
    }

    vectors[index] = row.embedding;
  }

  return {
    model,
    dimensions: embeddingSettings.dimensions,
    inputTokens,
    vectors,
  };
}
