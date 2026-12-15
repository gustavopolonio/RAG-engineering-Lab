import { and, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { QueryDatabase } from "../../db/client.ts";
import {
  documentIngestionRuns,
  indexVersionMembers,
  pipelineRuns,
  pipelineRunStages,
  pipelineVersions,
  pipelines,
} from "../../db/schema.ts";
import { clearPipelineStageDetails, closeOpenPipelineStages } from "./stage.queries.ts";

const now = sql`clock_timestamp()`;
const expired = sql`${pipelineRuns.deadlineAt} <= ${now}`;
const running = eq(pipelineRuns.status, "running");
const contextStage = alias(pipelineRunStages, "context_stage");
const generationStage = alias(pipelineRunStages, "generation_stage");

export async function findPipelineRun(
  db: QueryDatabase,
  {
    projectId,
    pipelineId,
    versionId,
    runId,
  }: {
    projectId: string;
    pipelineId: string;
    versionId: string;
    runId: string;
  },
) {
  const [run] = await db
    .select({
      runId: pipelineRuns.id,
      pipelineVersionId: pipelineRuns.pipelineVersionId,
      indexVersionId: pipelineRuns.indexVersionId,
      status: pipelineRuns.status,
      startedAt: pipelineRuns.startedAt,
      finishedAt: pipelineRuns.finishedAt,
      configuration: pipelineVersions.configuration,
      redacted: sql<boolean>`${pipelineRuns.query} IS NULL`,
      retrieval: {
        status: pipelineRunStages.status,
        reasonCode: pipelineRunStages.reasonCode,
        details: pipelineRunStages.details,
      },
      context: {
        status: contextStage.status,
        reasonCode: contextStage.reasonCode,
        details: contextStage.details,
      },
      generation: {
        status: generationStage.status,
        reasonCode: generationStage.reasonCode,
        details: generationStage.details,
      },
    })
    .from(pipelineRuns)
    .innerJoin(pipelineVersions, eq(pipelineVersions.id, pipelineRuns.pipelineVersionId))
    .innerJoin(pipelines, eq(pipelines.id, pipelineVersions.pipelineId))
    .leftJoin(
      pipelineRunStages,
      and(eq(pipelineRunStages.runId, pipelineRuns.id), eq(pipelineRunStages.stage, "retrieval")),
    )
    .leftJoin(
      contextStage,
      and(eq(contextStage.runId, pipelineRuns.id), eq(contextStage.stage, "context")),
    )
    .leftJoin(
      generationStage,
      and(eq(generationStage.runId, pipelineRuns.id), eq(generationStage.stage, "generation")),
    )
    .where(
      and(
        eq(pipelines.projectId, projectId),
        eq(pipelineVersions.pipelineId, pipelineId),
        eq(pipelineRuns.pipelineVersionId, versionId),
        eq(pipelineRuns.id, runId),
      ),
    );
  return run;
}

export async function interruptExpiredPipelineRuns(db: QueryDatabase, pipelineVersionId: string) {
  const interrupted = await db
    .update(pipelineRuns)
    .set({ status: "failed", failureCode: "PIPELINE_RUN_INTERRUPTED", finishedAt: now })
    .where(and(eq(pipelineRuns.pipelineVersionId, pipelineVersionId), running, expired))
    .returning({ id: pipelineRuns.id });
  if (interrupted.length > 0) {
    await closeOpenPipelineStages(
      db,
      inArray(
        pipelineRunStages.runId,
        interrupted.map(({ id }) => id),
      ),
      "PIPELINE_RUN_INTERRUPTED",
    );
  }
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
  if (finished && result.status === "failed") {
    await closeOpenPipelineStages(db, eq(pipelineRunStages.runId, runId), result.failureCode);
  }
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

  const affectedRuns = db
    .select({ id: pipelineRuns.id })
    .from(pipelineRuns)
    .where(inArray(pipelineRuns.indexVersionId, affectedIndexes));

  await db
    .update(pipelineRuns)
    .set({
      query: null,
      status: sql`CASE WHEN ${running} THEN 'failed' ELSE ${pipelineRuns.status} END`,
      failureCode: sql`CASE WHEN ${running} THEN 'INDEX_VERSION_UNAVAILABLE' ELSE ${pipelineRuns.failureCode} END`,
      finishedAt: sql`CASE WHEN ${running} THEN ${now} ELSE ${pipelineRuns.finishedAt} END`,
    })
    .where(inArray(pipelineRuns.indexVersionId, affectedIndexes));
  const stageScope = inArray(pipelineRunStages.runId, affectedRuns);
  await closeOpenPipelineStages(db, stageScope, "INDEX_VERSION_UNAVAILABLE");
  await clearPipelineStageDetails(db, stageScope);
}
