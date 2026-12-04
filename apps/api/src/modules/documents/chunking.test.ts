import { encode } from "gpt-tokenizer/encoding/cl100k_base";
import { describe, expect, it } from "vitest";
import { chunkDocumentText } from "./chunking.ts";

describe("token-aware document chunking", () => {
  it("returns no chunks for empty text and retains a short document as one chunk", () => {
    expect(chunkDocumentText("")).toEqual([]);
    expect(chunkDocumentText("hello world")).toEqual([
      {
        content: "hello world",
        startByte: 0,
        endByte: 11,
        startToken: 0,
        endToken: 2,
        tokenCount: 2,
      },
    ]);
  });

  it("uses 400-token windows with an 80-token overlap and keeps the final partial window", () => {
    const text = Array<string>(850).fill("policy").join(" ");
    const chunks = chunkDocumentText(text);
    expect(
      chunks.map(({ startToken, endToken, tokenCount }) => [startToken, endToken, tokenCount]),
    ).toEqual([
      [0, 400, 400],
      [320, 720, 400],
      [640, 850, 210],
    ]);
    expect(chunks.at(-1)?.endByte).toBe(Buffer.byteLength(text));
  });

  it.each([
    {
      overlapTokens: 2,
      ranges: [
        [0, 5],
        [3, 8],
        [6, 11],
        [9, 12],
      ],
    },
    {
      overlapTokens: 0,
      ranges: [
        [0, 5],
        [5, 10],
        [10, 12],
      ],
    },
  ])("uses a custom size with an overlap of $overlapTokens tokens", ({ overlapTokens, ranges }) => {
    const text = Array<string>(12).fill("policy").join(" ");
    const chunks = chunkDocumentText(text, { sizeTokens: 5, overlapTokens });
    expect(chunks.map(({ startToken, endToken }) => [startToken, endToken])).toEqual(ranges);
    expect(chunks.every(({ tokenCount }) => tokenCount <= 5)).toBe(true);
  });

  it.each([0, -1, 1.5, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
    "rejects invalid chunk size %s even for empty text",
    (sizeTokens) => {
      expect(() => chunkDocumentText("", { sizeTokens, overlapTokens: 0 })).toThrow(
        "Chunk size must be a positive integer in tokens.",
      );
    },
  );

  it.each([-1, 1.5, 5, 6])(
    "rejects invalid overlap %s for a five-token window",
    (overlapTokens) => {
      expect(() => chunkDocumentText("word", { sizeTokens: 5, overlapTokens })).toThrow(
        "Chunk overlap must be a nonnegative integer smaller than the chunk size.",
      );
    },
  );

  it("reports when a small budget cannot fit a complete character", () => {
    expect(chunkDocumentText("word", { sizeTokens: 1, overlapTokens: 0 })).toHaveLength(1);
    expect(() => chunkDocumentText("🙂", { sizeTokens: 1, overlapTokens: 0 })).toThrow(RangeError);
    const [chunk] = chunkDocumentText("🙂", { sizeTokens: 2, overlapTokens: 0 });
    expect(chunk).toMatchObject({ content: "🙂", tokenCount: 2 });
  });

  it("moves a token boundary that would otherwise split a UTF-8 character", () => {
    const prefix = Array<string>(399).fill("word").join(" ");
    const text = `${prefix}🙂漢字 ${"🌍 café ".repeat(110)}`;
    const bytes = Buffer.from(text);
    const chunks = chunkDocumentText(text);
    expect(chunks[0]).toMatchObject({ content: prefix, endToken: 399 });
    expect(chunks.at(-1)?.endByte).toBe(bytes.length);

    for (const [index, chunk] of chunks.entries()) {
      expect(chunk.content).not.toContain("\uFFFD");
      expect(chunk.content).toBe(bytes.toString("utf8", chunk.startByte, chunk.endByte));
      expect(chunk.tokenCount).toBe(encode(chunk.content).length);
      expect(chunk.tokenCount).toBeLessThanOrEqual(400);
      if (index > 0) {
        const previous = chunks[index - 1];
        expect(chunk.startToken).toBeGreaterThan(previous.startToken);
        expect(chunk.startToken).toBeLessThanOrEqual(previous.endToken);
        expect(previous.endToken - chunk.startToken).toBeLessThanOrEqual(80);
      }
    }
  });

  it("treats special-token spellings as literal text", () => {
    const content = "The document includes <|endoftext|> as an example.";
    const [chunk] = chunkDocumentText(content);
    expect(chunk.content).toBe(content);
    expect(chunk.tokenCount).toBeGreaterThan(8);
  });

  it("shortens overlap when its nominal start is inside a UTF-8 character", () => {
    const prefix = Array<string>(319).fill("word").join(" ");
    const chunks = chunkDocumentText(`${prefix}🙂${" policy".repeat(180)}`);
    expect(chunks[0].endToken).toBe(400);
    expect(chunks[1].startToken).toBe(321);
    expect(chunks[1].content).toMatch(/^ policy/);
  });

  it("handles a single long run at the upload byte limit", () => {
    const chunks = chunkDocumentText("a".repeat(1024 * 1024));
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.at(-1)?.endByte).toBe(1024 * 1024);
  });
});
