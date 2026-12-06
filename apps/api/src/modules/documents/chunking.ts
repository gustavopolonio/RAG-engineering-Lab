import { readFileSync } from "node:fs";
import { countTokens, encode } from "gpt-tokenizer/encoding/cl100k_base";

export type ChunkingOptions = {
  sizeTokens: number;
  overlapTokens: number;
};

export const defaultChunkingOptions = { sizeTokens: 400, overlapTokens: 80 } as const;
// Treat tokenizer markers in source documents as ordinary text.
const encodeOptions = { disallowedSpecial: new Set<string>() };

export type DocumentChunk = {
  content: string;
  startByte: number;
  endByte: number;
  startToken: number;
  endToken: number;
  tokenCount: number;
};

let tokenByteLengths: number[] | undefined;

function loadTokenByteLengths() {
  const vocabulary = new URL(import.meta.resolve("gpt-tokenizer/data/cl100k_base.tiktoken"));
  const lengths: number[] = [];
  for (const line of readFileSync(vocabulary, "utf8").trimEnd().split("\n")) {
    const [bytes, token] = line.split(" ");
    lengths[Number(token)] = Buffer.byteLength(bytes, "base64");
  }
  return lengths;
}

function isCharacterBoundary(bytes: Buffer, offset: number) {
  return offset === bytes.length || (bytes[offset] & 0xc0) !== 0x80;
}

function readChunk(
  bytes: Buffer,
  offsets: Uint32Array,
  startToken: number,
  sizeTokens: number,
): DocumentChunk {
  const startByte = offsets[startToken];
  const maxEndToken = startToken + Math.min(sizeTokens, offsets.length - 1 - startToken);

  for (let endToken = maxEndToken; endToken > startToken; endToken--) {
    const endByte = offsets[endToken];
    if (!isCharacterBoundary(bytes, endByte)) {
      continue;
    }

    const content = bytes.toString("utf8", startByte, endByte);
    // Encoding the slice on its own can produce a different count at its edges.
    const tokenCount = countTokens(content, encodeOptions);
    if (tokenCount <= sizeTokens) {
      return { content, startByte, endByte, startToken, endToken, tokenCount };
    }
  }

  throw new RangeError(
    "Chunk size is too small to fit a complete UTF-8 character at a token boundary.",
  );
}

export function validateChunkingOptions({ sizeTokens, overlapTokens }: ChunkingOptions) {
  if (!Number.isSafeInteger(sizeTokens) || sizeTokens <= 0) {
    throw new RangeError("Chunk size must be a positive integer in tokens.");
  }
  if (!Number.isSafeInteger(overlapTokens) || overlapTokens < 0 || overlapTokens >= sizeTokens) {
    throw new RangeError(
      "Chunk overlap must be a nonnegative integer smaller than the chunk size.",
    );
  }
}

export function chunkDocumentText(
  text: string,
  options: ChunkingOptions = defaultChunkingOptions,
  maxChunks = Infinity,
): DocumentChunk[] {
  validateChunkingOptions(options);
  const { sizeTokens, overlapTokens } = options;
  if (text === "") {
    return [];
  }

  const tokens = encode(text, encodeOptions);
  const bytes = Buffer.from(text);
  const lengths = (tokenByteLengths ??= loadTokenByteLengths());
  const offsets = new Uint32Array(tokens.length + 1);
  for (let index = 0; index < tokens.length; index++) {
    offsets[index + 1] = offsets[index] + lengths[tokens[index]];
  }

  const chunks: DocumentChunk[] = [];
  let startToken = 0;
  while (startToken < tokens.length) {
    if (chunks.length >= maxChunks) {
      throw new RangeError(`A document can produce at most ${maxChunks} chunks for embedding.`);
    }
    const chunk = readChunk(bytes, offsets, startToken, sizeTokens);
    chunks.push(chunk);
    if (chunk.endToken === tokens.length) {
      break;
    }

    // Advance to a character boundary if the nominal overlap starts mid-character.
    startToken = Math.max(startToken + 1, chunk.endToken - overlapTokens);
    while (!isCharacterBoundary(bytes, offsets[startToken])) {
      startToken++;
    }
  }
  return chunks;
}
