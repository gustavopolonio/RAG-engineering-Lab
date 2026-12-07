import OpenAI from "openai";
import { describe, expect, it, vi } from "vitest";
import { embedQuery } from "./embedding.ts";

const embedding = Array<number>(1536).fill(0.25);

function providerResponse(index = 0, model = "text-embedding-3-small") {
  return { model, usage: { prompt_tokens: 9 }, data: [{ index, embedding }] };
}

describe("OpenAI query embedding", () => {
  it("embeds one question with the ingestion settings and returns usage", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(Response.json(providerResponse()));
    const client = new OpenAI({ apiKey: "test-key", fetch });
    const query = "How do I return <|endoftext|>?";

    await expect(embedQuery(query, client)).resolves.toEqual({
      model: "text-embedding-3-small",
      dimensions: 1536,
      inputTokens: 9,
      embedding,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({
      model: "text-embedding-3-small",
      dimensions: 1536,
      input: [query],
      encoding_format: "float",
    });
  });

  it.each([
    { query: " \n\t", message: /nonblank/ },
    { query: " token".repeat(8192), message: /8191 tokens/ },
  ])("rejects an invalid query before calling OpenAI ($message)", async ({ query, message }) => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    const client = new OpenAI({ apiKey: "test-key", fetch });

    await expect(embedQuery(query, client)).rejects.toMatchObject({
      status: 400,
      code: "INVALID_RETRIEVAL_QUERY",
      message: expect.stringMatching(message),
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    { description: "a wrong index", response: providerResponse(1) },
    { description: "a different model", response: providerResponse(0, "text-embedding-3-large") },
  ])("rejects a response with $description", async ({ response }) => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json(response));
    const client = new OpenAI({ apiKey: "test-key", fetch });

    await expect(embedQuery("Returns policy", client)).rejects.toThrow(/invalid/);
  });

  it("reports provider failure without retrying automatically", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(new Response(null, { status: 503 }));
    const client = new OpenAI({ apiKey: "test-key", fetch });

    await expect(embedQuery("Returns policy", client)).rejects.toThrow(
      "OpenAI embedding request failed.",
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
