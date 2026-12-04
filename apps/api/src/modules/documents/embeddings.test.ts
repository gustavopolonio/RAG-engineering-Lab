import OpenAI from "openai";
import { describe, expect, it, vi } from "vitest";
import type { DocumentChunk } from "./chunking.ts";
import { embedDocumentChunks } from "./embeddings.ts";

function makeChunk(index: number): DocumentChunk {
  return {
    content: String(index + 1),
    startByte: index * 2,
    endByte: index * 2 + 1,
    startToken: index,
    endToken: index + 1,
    tokenCount: 1,
  };
}

function batchResponse(data: { index: number; embedding: number[] }[]) {
  return { data, model: "text-embedding-3-small", usage: { prompt_tokens: data.length } };
}

function vector(value: number) {
  return Array<number>(1536).fill(value);
}

describe("OpenAI document embeddings", () => {
  it("sends bounded batches and matches reordered vectors to the original chunks", async () => {
    const chunks = Array.from({ length: 35 }, (_, index) => makeChunk(index));
    const capturedInputs: string[][] = [];
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (_request, options) => {
      const body = JSON.parse(String(options?.body)) as { input: string[] };
      expect(body).toMatchObject({
        model: "text-embedding-3-small",
        dimensions: 1536,
        encoding_format: "float",
      });
      capturedInputs.push(body.input);
      const data = body.input.map((text, index) => ({ index, embedding: vector(Number(text)) }));
      return Response.json(batchResponse(data.reverse()));
    });
    const client = new OpenAI({ apiKey: "test-key", fetch });

    const result = await embedDocumentChunks("document-version", chunks, client);
    expect(capturedInputs).toEqual([
      chunks.slice(0, 32).map(({ content }) => content),
      chunks.slice(32).map(({ content }) => content),
    ]);
    expect(result).toMatchObject({
      documentVersionId: "document-version",
      model: "text-embedding-3-small",
      dimensions: 1536,
      inputTokens: 35,
    });
    expect(result.chunks).toEqual(
      chunks.map((chunk, index) => ({ ...chunk, embedding: vector(index + 1) })),
    );
  });

  it.each([
    {
      description: "missing result",
      response: batchResponse([{ index: 0, embedding: vector(1) }]),
    },
    {
      description: "duplicate index",
      response: batchResponse([
        { index: 0, embedding: vector(1) },
        { index: 0, embedding: vector(2) },
      ]),
    },
    {
      description: "out-of-range index",
      response: batchResponse([
        { index: 0, embedding: vector(1) },
        { index: 2, embedding: vector(2) },
      ]),
    },
    {
      description: "wrong dimensions",
      response: batchResponse([
        { index: 0, embedding: [1] },
        { index: 1, embedding: vector(2) },
      ]),
    },
    {
      description: "zero vector",
      response: batchResponse([
        { index: 0, embedding: vector(0) },
        { index: 1, embedding: vector(2) },
      ]),
    },
    {
      description: "nonfinite value",
      response: batchResponse([
        { index: 0, embedding: vector(Infinity) },
        { index: 1, embedding: vector(2) },
      ]),
    },
  ])("rejects a response with $description", async ({ response }) => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json(response));
    const client = new OpenAI({ apiKey: "test-key", fetch });
    await expect(
      embedDocumentChunks("document-version", [makeChunk(0), makeChunk(1)], client),
    ).rejects.toThrow(/OpenAI returned an invalid/);
  });

  it("validates all chunk sizes before making any requests", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    const client = new OpenAI({ apiKey: "test-key", fetch });
    const chunks = Array.from({ length: 32 }, (_, index) => makeChunk(index));
    chunks.push({ ...makeChunk(32), tokenCount: 8192 });
    await expect(embedDocumentChunks("document-version", chunks, client)).rejects.toThrow(
      /8191 tokens/,
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("aborts the run on an upstream error without retrying the request", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(new Response("Unavailable", { status: 503 }));
    const client = new OpenAI({ apiKey: "test-key", fetch });
    const chunks = Array.from({ length: 35 }, (_, index) => makeChunk(index));
    await expect(embedDocumentChunks("document-version", chunks, client)).rejects.toThrow(
      "OpenAI embedding request failed.",
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
