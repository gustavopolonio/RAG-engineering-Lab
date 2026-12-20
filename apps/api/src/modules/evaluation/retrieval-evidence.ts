import type { RetrievedChunk } from "../retrieval/contracts.ts";
import { validateRankingOptions } from "../retrieval/validation.ts";

export type RankedChunk = Pick<RetrievedChunk, "chunkId" | "documentVersionId">;

export function collectRetrievalEvidence(
  expectedRelevantSourceIds: readonly string[] | null,
  rankedChunks: readonly RankedChunk[],
  topK: number,
) {
  validateRankingOptions(topK);
  // Duplicate chunks still occupy their original slots in the ranking.
  const chunksAtK = rankedChunks
    .slice(0, topK)
    .map(({ chunkId, documentVersionId }) => ({ chunkId, documentVersionId }));
  const retrievedIds = new Set(chunksAtK.map(({ documentVersionId }) => documentVersionId));
  const expectedIds =
    expectedRelevantSourceIds === null ? null : [...new Set(expectedRelevantSourceIds)];
  return {
    rankedChunks: chunksAtK,
    expectedDocumentVersionIds: expectedIds,
    retrievedDocumentVersionIds: [...retrievedIds],
    matchedDocumentVersionIds: expectedIds?.filter((id) => retrievedIds.has(id)) ?? [],
    missedDocumentVersionIds: expectedIds?.filter((id) => !retrievedIds.has(id)) ?? [],
  };
}

export type RetrievalEvidence = ReturnType<typeof collectRetrievalEvidence>;
