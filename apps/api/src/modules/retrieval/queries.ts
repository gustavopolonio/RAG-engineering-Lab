import { and, cosineDistance, eq, gte, inArray, isNull, sql, type SQL } from "drizzle-orm";
import type { QueryDatabase } from "../../db/client.ts";
import { documentChunks, documentVersions } from "../../db/schema.ts";
import type { RetrievedChunk } from "./contracts.ts";
import { indexChunkScope } from "./index.queries.ts";
import { validateRankingOptions } from "./validation.ts";

const chunkFields = {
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
};

export function selectIndexedChunksById(
  db: QueryDatabase,
  indexVersionId: string,
  chunkIds: string[],
) {
  return db
    .select(chunkFields)
    .from(documentChunks)
    .innerJoin(documentVersions, eq(documentVersions.id, documentChunks.documentVersionId))
    .where(
      and(
        inArray(documentChunks.id, chunkIds),
        indexChunkScope(db, indexVersionId),
        isNull(documentVersions.deletedAt),
      ),
    );
}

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
    .select({ ...chunkFields, similarity })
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
