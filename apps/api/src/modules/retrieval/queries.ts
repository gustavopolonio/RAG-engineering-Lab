import { and, cosineDistance, eq, gte, isNull, sql, type SQL } from "drizzle-orm";
import type { QueryDatabase } from "../../db/client.ts";
import { documentChunks, documentVersions } from "../../db/schema.ts";
import type { RetrievedChunk } from "./contracts.ts";
import { validateRankingOptions } from "./validation.ts";

export function rankStoredChunks(
  db: QueryDatabase,
  query: { model: string; embedding: number[] },
  candidateScope: SQL,
  topK: number,
  minSimilarity?: number,
): Promise<RetrievedChunk[]> {
  validateRankingOptions(topK, minSimilarity);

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
