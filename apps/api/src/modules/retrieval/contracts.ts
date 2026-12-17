import type { RecordProviderCall } from "../../ai/telemetry.ts";

export type RetrievalRequest = {
  projectId: string;
  indexVersionId: string;
  query: string;
  /** Maximum number of matches. Must be a positive safe integer. */
  topK: number;
  /** Inclusive cosine similarity threshold between -1 and 1. Omit to skip score filtering. */
  minSimilarity?: number;
};

export type RetrievedChunk = {
  chunkId: string;
  documentVersionId: string;
  filename: string;
  content: string;
  position: number;
  tokenCount: number;
  /** Zero-based offsets into normalized source text, with exclusive ends. */
  startByte: number;
  endByte: number;
  startToken: number;
  endToken: number;
  similarity: number;
};

export type RetrievalResult = {
  indexVersionId: string;
  /** Highest similarity first. Empty when the search finds no eligible chunks. */
  matches: RetrievedChunk[];
};

export interface Retriever {
  retrieve(
    request: RetrievalRequest,
    recordEmbedding?: RecordProviderCall,
  ): Promise<RetrievalResult>;
}
