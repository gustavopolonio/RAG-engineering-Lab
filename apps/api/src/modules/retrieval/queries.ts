import { and, cosineDistance, eq, gte, isNull, sql, type SQL } from "drizzle-orm";
import type { QueryDatabase } from "../../db/client.ts";
import { documentChunks, documentVersions } from "../../db/schema.ts";
import type { RetrievedChunk } from "./contracts.ts";

export function rankStoredChunks(
  db: QueryDatabase,
  query: { model: string; embedding: number[] },
  candidateScope: SQL,
  topK: number,
  minSimilarity?: number,
): Promise<RetrievedChunk[]> {
  if (!Number.isSafeInteger(topK) || topK < 1) {
    throw new RangeError("Top-K must be a positive safe integer.");
  }
  if (
    minSimilarity !== undefined &&
    (!Number.isFinite(minSimilarity) || minSimilarity < -1 || minSimilarity > 1)
  ) {
    throw new RangeError("Minimum similarity must be a finite number between -1 and 1.");
  }

  const distance = cosineDistance(documentChunks.embedding, query.embedding);
  const similarity = sql<number>`1 - (${distance})`.mapWith(Number);
  return db
    .select({
      chunkId: documentChunks.id,
      documentVersionId: documentChunks.documentVersionId,
      filename: documentVersions.filename,
      content: documentChunks.content,
      position: documentChunks.position,
      tokenCount: documentChunks.tokenCount,
      startByte: documentChunks.startByte,
      endByte: documentChunks.endByte,
      startToken: documentChunks.startToken,
      endToken: documentChunks.endToken,
      similarity,
    })
    .from(documentChunks)
    .innerJoin(documentVersions, eq(documentVersions.id, documentChunks.documentVersionId))
    .where(
      and(
        candidateScope,
        eq(documentChunks.embeddingModel, query.model),
        isNull(documentVersions.deletedAt),
        minSimilarity === undefined ? undefined : gte(similarity, minSimilarity),
      ),
    )
    .orderBy(distance, documentChunks.id)
    .limit(topK);
}
