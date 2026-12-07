import { and, cosineDistance, eq, isNull, sql, type SQL } from "drizzle-orm";
import type { QueryDatabase } from "../../db/client.ts";
import { documentChunks, documentVersions } from "../../db/schema.ts";

export function rankStoredChunks(
  db: QueryDatabase,
  query: { model: string; embedding: number[] },
  candidateScope: SQL,
  topK: number,
) {
  if (!Number.isSafeInteger(topK) || topK < 1) {
    throw new RangeError("Top-K must be a positive safe integer.");
  }

  const distance = cosineDistance(documentChunks.embedding, query.embedding);
  return db
    .select({
      chunkId: documentChunks.id,
      similarity: sql<number>`1 - (${distance})`.mapWith(Number),
    })
    .from(documentChunks)
    .innerJoin(documentVersions, eq(documentVersions.id, documentChunks.documentVersionId))
    .where(
      and(
        candidateScope,
        eq(documentChunks.embeddingModel, query.model),
        isNull(documentVersions.deletedAt),
      ),
    )
    .orderBy(distance, documentChunks.id)
    .limit(topK);
}
