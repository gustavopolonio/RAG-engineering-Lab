import type { LoadedDocument } from "./load-documents.mts";

export interface ChunkOptions {
  size: number;
  overlap: number;
}

export interface DocumentChunk {
  filename: string;
  startOffset: number;
  endOffset: number;
  content: string;
}

export const defaultChunkOptions = { size: 400, overlap: 80 } as const;

export function chunkDocument(
  document: LoadedDocument,
  { size, overlap }: ChunkOptions = defaultChunkOptions,
): DocumentChunk[] {
  if (!Number.isSafeInteger(size) || size <= 0) {
    throw new RangeError("Chunk size must be a positive integer.");
  }
  if (!Number.isSafeInteger(overlap) || overlap < 0 || overlap >= size) {
    throw new RangeError("Chunk overlap must be an integer from zero up to the chunk size minus one.");
  }

  const characters = Array.from(document.content);
  const step = size - overlap;
  const chunks: DocumentChunk[] = [];

  for (let startOffset = 0; startOffset < characters.length; startOffset += step) {
    const endOffset = Math.min(startOffset + size, characters.length);
    chunks.push({
      filename: document.filename,
      startOffset,
      endOffset,
      content: characters.slice(startOffset, endOffset).join(""),
    });

    if (endOffset === characters.length) {
      break;
    }
  }

  return chunks;
}
