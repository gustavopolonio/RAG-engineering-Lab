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
});
