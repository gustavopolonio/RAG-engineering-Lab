import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { QueryDatabase } from "../../db/client.ts";
import { pipelineRuns, pipelineRunStages } from "../../db/schema.ts";
import { ApiError } from "../../http/errors.ts";
import { answerStages, type AnswerStageEvent } from "../generation/contracts.ts";

const now = sql`clock_timestamp()`;

export async function insertPipelineRunStages(db: QueryDatabase, runId: string) {
  await db
    .insert(pipelineRunStages)
    .values(answerStages.map((stage) => ({ runId, stage, status: "pending" as const })));
}

export async function recordPipelineRunStage(
  db: QueryDatabase,
  runId: string,
  { stage, ...event }: AnswerStageEvent,
) {
  // Deletion and expiration lock the same parent before clearing or closing stages.
  const [run] = await db
    .select({
      status: pipelineRuns.status,
      failureCode: pipelineRuns.failureCode,
      expired: sql<boolean>`${pipelineRuns.deadlineAt} <= ${now}`,
    })
    .from(pipelineRuns)
    .where(eq(pipelineRuns.id, runId))
    .for("update");
  if (run?.failureCode === "INDEX_VERSION_UNAVAILABLE") {
    throw new ApiError(409, run.failureCode, "A source in this index was deleted.");
  }
  if (run?.status !== "running" || run.expired) {
    throw new ApiError(409, "PIPELINE_RUN_INTERRUPTED", "The pipeline run was interrupted.");
  }

  const expected = event.status === "completed" ? "running" : "pending";
  const [updated] = await db
    .update(pipelineRunStages)
    .set({ ...event, ...(event.status === "running" ? { startedAt: now } : { finishedAt: now }) })
    .where(
      and(
        eq(pipelineRunStages.runId, runId),
        eq(pipelineRunStages.stage, stage),
        eq(pipelineRunStages.status, expected),
      ),
    )
    .returning({ stage: pipelineRunStages.stage });
  if (!updated) throw new Error("The pipeline stage is missing or out of sequence.");
}

export async function closeOpenPipelineStages(
  db: QueryDatabase,
  runScope: SQL,
  reasonCode: string,
) {
  await db
    .update(pipelineRunStages)
    .set({
      status: sql`CASE WHEN ${pipelineRunStages.status} = 'running' THEN 'failed' ELSE 'skipped' END`,
      finishedAt: now,
      reasonCode,
    })
    .where(and(runScope, inArray(pipelineRunStages.status, ["running", "pending"])));
}

export async function clearPipelineStageDetails(db: QueryDatabase, runScope: SQL) {
  await db.update(pipelineRunStages).set({ details: null }).where(runScope);
}
