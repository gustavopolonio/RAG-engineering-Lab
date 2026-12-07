import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import type { QueryDatabase } from "../../db/client.ts";
import { documentChunks, documentIngestionRuns } from "../../db/schema.ts";
import type { DocumentChunk } from "./chunking.ts";

type ChunkSetSettings = Pick<
  typeof documentChunks.$inferInsert,
  "documentVersionId" | "processingVersion" | "embeddingModel" | "sizeTokens" | "overlapTokens"
>;

const insertBatchSize = 256;
const runDeadline = sql`clock_timestamp() + interval '60 seconds'`;
const expired = sql<boolean>`${documentIngestionRuns.deadlineAt} <= clock_timestamp()`;

function activeRun(runId: string) {
  return and(
    eq(documentIngestionRuns.id, runId),
    eq(documentIngestionRuns.status, "processing"),
    sql`${documentIngestionRuns.deadlineAt} > clock_timestamp()`,
  );
}

export async function insertIngestionRun(db: QueryDatabase, settings: ChunkSetSettings) {
  const [run] = await db
    .insert(documentIngestionRuns)
    .values({
      ...settings,
      status: "processing",
      stage: "chunking",
      deadlineAt: runDeadline,
    })
    .returning({ id: documentIngestionRuns.id });
  return run;
}

function storedChunkScope(settings: ChunkSetSettings) {
  return and(
    eq(documentChunks.documentVersionId, settings.documentVersionId),
    eq(documentChunks.processingVersion, settings.processingVersion),
    eq(documentChunks.embeddingModel, settings.embeddingModel),
    eq(documentChunks.sizeTokens, settings.sizeTokens),
    eq(documentChunks.overlapTokens, settings.overlapTokens),
  );
}

export function countStoredChunks(db: QueryDatabase, settings: ChunkSetSettings) {
  return db.$count(documentChunks, storedChunkScope(settings));
}

export function selectStoredChunks(
  db: QueryDatabase,
  settings: ChunkSetSettings,
  offset: number,
  pageSize: number,
) {
  return db
    .select({
      position: documentChunks.position,
      content: documentChunks.content,
      tokenCount: documentChunks.tokenCount,
      startByte: documentChunks.startByte,
      endByte: documentChunks.endByte,
      startToken: documentChunks.startToken,
      endToken: documentChunks.endToken,
    })
    .from(documentChunks)
    .where(and(storedChunkScope(settings), gte(documentChunks.position, offset)))
    .orderBy(documentChunks.position)
    .limit(pageSize);
}

export async function insertEmbeddedChunks(
  db: QueryDatabase,
  settings: ChunkSetSettings,
  chunks: readonly (DocumentChunk & { embedding: number[] })[],
) {
  for (let start = 0; start < chunks.length; start += insertBatchSize) {
    const rows = chunks.slice(start, start + insertBatchSize).map((chunk, index) => ({
      ...settings,
      ...chunk,
      position: start + index,
    }));
    await db.insert(documentChunks).values(rows);
  }
}

export async function updateIngestionRunStage(
  db: QueryDatabase,
  runId: string,
  stage: "embedding" | "storing",
) {
  const [updated] = await db
    .update(documentIngestionRuns)
    .set({ stage })
    .where(activeRun(runId))
    .returning({ id: documentIngestionRuns.id });
  return updated;
}

export async function completeIngestionRun(
  db: QueryDatabase,
  runId: string,
  chunkCount: number,
  reused: boolean,
) {
  const [completed] = await db
    .update(documentIngestionRuns)
    .set({
      status: "ready",
      stage: "complete",
      chunkCount,
      reused,
      finishedAt: sql`clock_timestamp()`,
    })
    .where(activeRun(runId))
    .returning();
  return completed;
}

export async function failIngestionRun(db: QueryDatabase, runId: string) {
  const [failed] = await db
    .update(documentIngestionRuns)
    .set({
      status: "failed",
      failureReason: sql`case when ${expired} then 'interrupted' else 'processing_failed' end`,
      finishedAt: sql`clock_timestamp()`,
    })
    .where(and(eq(documentIngestionRuns.id, runId), eq(documentIngestionRuns.status, "processing")))
    .returning();
  return failed;
}

export async function findIngestionRun(db: QueryDatabase, runId: string) {
  const [run] = await db
    .select()
    .from(documentIngestionRuns)
    .where(eq(documentIngestionRuns.id, runId));
  return run;
}

export function interruptExpiredIngestionRuns(db: QueryDatabase, documentVersionId: string) {
  return db
    .update(documentIngestionRuns)
    .set({ status: "failed", failureReason: "interrupted", finishedAt: sql`clock_timestamp()` })
    .where(
      and(
        eq(documentIngestionRuns.documentVersionId, documentVersionId),
        eq(documentIngestionRuns.status, "processing"),
        expired,
      ),
    );
}

export function interruptIngestionRuns(db: QueryDatabase, versionIds: string[]) {
  return db
    .update(documentIngestionRuns)
    .set({ status: "failed", failureReason: "interrupted", finishedAt: sql`clock_timestamp()` })
    .where(
      and(
        inArray(documentIngestionRuns.documentVersionId, versionIds),
        eq(documentIngestionRuns.status, "processing"),
      ),
    );
}

export function selectRecentIngestionRuns(db: QueryDatabase, documentVersionId: string) {
  return db
    .select()
    .from(documentIngestionRuns)
    .where(eq(documentIngestionRuns.documentVersionId, documentVersionId))
    .orderBy(desc(documentIngestionRuns.startedAt), documentIngestionRuns.id)
    .limit(20);
}
