import { and, eq, inArray, sql } from "drizzle-orm";
import type { QueryDatabase } from "../../db/client.ts";
import { documentIngestionRuns, indexVersionMembers, pipelineRuns } from "../../db/schema.ts";

const now = sql`clock_timestamp()`;
const expired = sql`${pipelineRuns.deadlineAt} <= ${now}`;
const running = eq(pipelineRuns.status, "running");

export async function interruptExpiredPipelineRuns(db: QueryDatabase, pipelineVersionId: string) {
  await db
    .update(pipelineRuns)
    .set({ status: "failed", failureCode: "PIPELINE_RUN_INTERRUPTED", finishedAt: now })
    .where(and(eq(pipelineRuns.pipelineVersionId, pipelineVersionId), running, expired));
}

export async function insertPipelineRun(
  db: QueryDatabase,
  {
    pipelineVersionId,
    indexVersionId,
    query,
  }: { pipelineVersionId: string; indexVersionId: string; query: string },
) {
  const [run] = await db
    .insert(pipelineRuns)
    .values({
      pipelineVersionId,
      indexVersionId,
      query,
      status: "running",
      deadlineAt: sql`${now} + interval '90 seconds'`,
    })
    .returning({ id: pipelineRuns.id });
  return run.id;
}

type RunResult =
  | { status: "completed"; outcome: "answered" | "insufficient_evidence" }
  | { status: "failed"; failureCode: string };

export async function finishPipelineRun(db: QueryDatabase, runId: string, result: RunResult) {
  const [finished] = await db
    .update(pipelineRuns)
    .set({ ...result, finishedAt: now })
    .where(
      and(
        eq(pipelineRuns.id, runId),
        running,
        result.status === "completed" ? sql`NOT (${expired})` : undefined,
      ),
    )
    .returning({ id: pipelineRuns.id });
  return Boolean(finished);
}

export async function invalidatePipelineRunsForDocuments(db: QueryDatabase, versionIds: string[]) {
  const affectedIndexes = db
    .select({ id: indexVersionMembers.indexVersionId })
    .from(indexVersionMembers)
    .innerJoin(
      documentIngestionRuns,
      eq(documentIngestionRuns.id, indexVersionMembers.ingestionRunId),
    )
    .where(inArray(documentIngestionRuns.documentVersionId, versionIds));

  await db
    .update(pipelineRuns)
    .set({
      query: null,
      status: sql`CASE WHEN ${running} THEN 'failed' ELSE ${pipelineRuns.status} END`,
      failureCode: sql`CASE WHEN ${running} THEN 'INDEX_VERSION_UNAVAILABLE' ELSE ${pipelineRuns.failureCode} END`,
      finishedAt: sql`CASE WHEN ${running} THEN ${now} ELSE ${pipelineRuns.finishedAt} END`,
    })
    .where(inArray(pipelineRuns.indexVersionId, affectedIndexes));
}
