export type IndexMember = {
  ingestionRunId: string;
  filename: string;
  version: number;
  sizeTokens: number;
  overlapTokens: number;
};

export type IndexCandidate = IndexMember & {
  documentId: string;
  embeddingModel: string;
  startedAt: string;
};

export type IndexVersion = {
  indexVersionId: string;
  embeddingModel: string;
  dimensions: number;
  createdAt: string;
  unavailable: boolean;
  members: IndexMember[];
};

export type SearchResult = {
  indexVersionId: string;
  matches: {
    chunkId: string;
    documentVersionId: string;
    filename: string;
    content: string;
    position: number;
    tokenCount: number;
    startByte: number;
    endByte: number;
    startToken: number;
    endToken: number;
    similarity: number;
  }[];
};
