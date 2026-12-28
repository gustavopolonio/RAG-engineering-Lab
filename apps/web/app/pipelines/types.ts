export type Pipeline = { id: string; name: string };

export type ChunkingOptions = { sizeTokens: number; overlapTokens: number };

export type PipelineVersion = {
  id: string;
  indexVersionId: string | null;
  version: number;
  createdAt: string;
  configuration: {
    embedding?: { model: string; dimensions: number };
    chunking?: ChunkingOptions | { variants: ChunkingOptions[] };
    retrieval?: { topK: number; minSimilarity?: number };
    generation?: { model: string; maxOutputTokens: number; maxContextTokens: number };
    prompt?: { id: string; version: number; customInstructions?: string };
  };
};

export type PipelineRunResult = {
  runId: string;
};

export type Citation = {
  sourceId: string;
  chunkId: string;
  filename: string;
  startByte: number;
  endByte: number;
};
