import { countTokens } from "gpt-tokenizer/encoding/o200k_base";
import { describe, expect, it } from "vitest";
import type { RetrievedChunk } from "../retrieval/contracts.ts";
import { buildGenerationSources } from "./context.ts";

describe("generation context", () => {
  it("assigns source IDs in retrieval order and preserves verbatim text and citation metadata", () => {
    const returns = {
      chunkId: "returns-chunk",
      documentVersionId: "returns-version",
      filename: "returns.md",
      content: "\nDevolução em 30 dias.  ",
      startByte: 40,
      endByte: 66,
    };
    const shipping = {
      chunkId: "shipping-chunk",
      documentVersionId: "shipping-version",
      filename: "shipping.md",
      content: "Orders ship for free.",
      startByte: 0,
      endByte: 21,
    };
    const matches: readonly RetrievedChunk[] = [
      { ...returns, position: 3, tokenCount: 8, startToken: 10, endToken: 18, similarity: 0.9 },
      { ...shipping, position: 0, tokenCount: 5, startToken: 0, endToken: 5, similarity: 0.5 },
    ];

    expect(buildGenerationSources(matches)).toEqual([
      { ...returns, sourceId: "S1" },
      { ...shipping, sourceId: "S2" },
    ]);
    expect(buildGenerationSources(matches.slice(1))).toEqual([{ ...shipping, sourceId: "S1" }]);
  });

  it("returns empty context when retrieval finds no matches", () => {
    expect(buildGenerationSources([])).toEqual([]);
  });

  function match(position: number, content: string): RetrievedChunk {
    return {
      chunkId: `chunk-${position}`,
      documentVersionId: "document-version",
      filename: "policy.md",
      content,
      position,
      tokenCount: 1,
      startByte: 0,
      endByte: Buffer.byteLength(content),
      startToken: 0,
      endToken: 1,
      similarity: 1 - position / 10,
    };
  }

  it("counts serialized sources at the exact limit and stops at the first passage that exceeds it", () => {
    const first = match(0, '"Devolução"\n<|endoftext|>');
    const second = match(1, " token".repeat(100));
    const third = match(2, "OK");
    const firstSource = { sourceId: "S1", content: first.content };
    const options = { disallowedSpecial: new Set<string>() };
    const exactBudget = countTokens(JSON.stringify([firstSource]), options);
    const budgetWithShorterPassage = countTokens(
      JSON.stringify([firstSource, { sourceId: "S2", content: third.content }]),
      options,
    );

    expect(buildGenerationSources([first], exactBudget)).toHaveLength(1);
    expect(buildGenerationSources([first], exactBudget - 1)).toEqual([]);
    expect(buildGenerationSources([first, third], budgetWithShorterPassage)).toHaveLength(2);
    expect(buildGenerationSources([first, second, third], budgetWithShorterPassage)).toEqual([
      expect.objectContaining({ sourceId: "S1", chunkId: first.chunkId, content: first.content }),
    ]);
  });

  it("applies the default budget to passages larger than 2,500 tokens", () => {
    const tooLong = match(0, " token".repeat(2_501));
    expect(buildGenerationSources([tooLong, match(1, "OK")])).toEqual([]);
    expect(buildGenerationSources([tooLong], 3_000)).toHaveLength(1);
  });

  it("rejects an invalid budget", () => {
    for (const budget of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => buildGenerationSources([], budget)).toThrow(RangeError);
    }
  });
});
