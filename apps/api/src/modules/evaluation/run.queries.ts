import { and, asc, desc, eq, getTableColumns, inArray, isNull, or, sql } from "drizzle-orm";
import type { QueryDatabase } from "../../db/client.ts";
import {
  documentIngestionRuns,
  evaluationDatasetVersions,
  evaluationResults,
  evaluationRuns,
  evaluationTestCases,
  evaluationTestCaseSources,
  indexVersionMembers,
  pipelineVersions,
} from "../../db/schema.ts";
import { attachReviews, deleteRunReviews } from "./review.queries.ts";

const now = sql`clock_timestamp()`;
const running = eq(evaluationRuns.status, "running");
const expired = sql`${evaluationRuns.deadlineAt} <= ${now}`;

export async function insertEvaluationRun(
  db: QueryDatabase,
  values: Omit<typeof evaluationRuns.$inferInsert, "status">,
  testCaseIds: string[],
) {
  const [run] = await db
    .insert(evaluationRuns)
    .values({
      ...values,
      status: "running",
    })
    .returning();
  await db.insert(evaluationResults).values(
    testCaseIds.map((testCaseId) => ({
      evaluationRunId: run.id,
      testCaseId,
      status: "pending" as const,
    })),
  );
  return run;
}

export async function lockEvaluationRun(db: QueryDatabase, runId: string) {
  const [run] = await db
    .select({ ...getTableColumns(evaluationRuns), expired: sql<boolean>`${expired}` })
    .from(evaluationRuns)
    .where(eq(evaluationRuns.id, runId))
    .for("update");
  return run;
}

export async function updateEvaluationCase(
  db: QueryDatabase,
  runId: string,
  testCaseId: string,
  expectedStatus: "pending" | "running",
  values: Partial<typeof evaluationResults.$inferInsert>,
) {
  const [updated] = await db
    .update(evaluationResults)
    .set(values)
    .where(
      and(
        eq(evaluationResults.evaluationRunId, runId),
        eq(evaluationResults.testCaseId, testCaseId),
        eq(evaluationResults.status, expectedStatus),
      ),
    )
    .returning({ id: evaluationResults.id });
  return Boolean(updated);
}

export function skipPendingCases(db: QueryDatabase, runIds: string[], failureCode: string) {
  return db
    .update(evaluationResults)
    .set({ status: "not_run", failureCode, finishedAt: now })
    .where(
      and(
        inArray(evaluationResults.evaluationRunId, runIds),
        eq(evaluationResults.status, "pending"),
      ),
    )
    .returning({ id: evaluationResults.id });
}

async function closeOpenCases(db: QueryDatabase, runIds: string[], failureCode: string) {
  if (runIds.length === 0) return;
  await skipPendingCases(db, runIds, failureCode);
  await db
    .update(evaluationResults)
    .set({ status: "execution_failed", failureCode, finishedAt: now })
    .where(
      and(
        inArray(evaluationResults.evaluationRunId, runIds),
        eq(evaluationResults.status, "running"),
      ),
    );
}

export async function finishEvaluationRun(db: QueryDatabase, runId: string, failureCode?: string) {
  const [finished] = await db
    .update(evaluationRuns)
    .set({
      status: failureCode ? "failed" : "completed",
      failureCode: failureCode ?? null,
      finishedAt: now,
    })
    .where(and(eq(evaluationRuns.id, runId), running))
    .returning({ id: evaluationRuns.id });
  if (finished && failureCode) await closeOpenCases(db, [runId], failureCode);
  return Boolean(finished);
}

export async function interruptExpiredEvaluationRuns(db: QueryDatabase, projectId: string) {
  const failureCode = "EVALUATION_RUN_INTERRUPTED";
  const interrupted = await db
    .update(evaluationRuns)
    .set({ status: "failed", failureCode, finishedAt: now })
    .where(and(eq(evaluationRuns.projectId, projectId), running, expired))
    .returning({ id: evaluationRuns.id });
  await closeOpenCases(
    db,
    interrupted.map(({ id }) => id),
    failureCode,
  );
}

const runFields = {
  ...getTableColumns(evaluationRuns),
  datasetId: evaluationDatasetVersions.datasetId,
  pipelineId: pipelineVersions.pipelineId,
};

function evaluationRunQuery(db: QueryDatabase) {
  return db
    .select(runFields)
    .from(evaluationRuns)
    .innerJoin(
      evaluationDatasetVersions,
      eq(evaluationDatasetVersions.id, evaluationRuns.datasetVersionId),
    )
    .innerJoin(pipelineVersions, eq(pipelineVersions.id, evaluationRuns.pipelineVersionId));
}

export function selectEvaluationRuns(
  db: QueryDatabase,
  projectId: string,
  scope?: { experimentId: string; experimentExecutionId?: string },
  lock?: "share",
) {
  const query = evaluationRunQuery(db)
    .where(
      and(
        eq(evaluationRuns.projectId, projectId),
        scope ? eq(evaluationRuns.experimentId, scope.experimentId) : undefined,
        scope?.experimentExecutionId
          ? eq(evaluationRuns.experimentExecutionId, scope.experimentExecutionId)
          : undefined,
      ),
    )
    .orderBy(desc(evaluationRuns.startedAt), evaluationRuns.id);
  return lock ? query.for(lock, { of: evaluationRuns }) : query;
}

export async function findEvaluationRun(db: QueryDatabase, projectId: string, runId: string) {
  const [run] = await evaluationRunQuery(db)
    .where(and(eq(evaluationRuns.projectId, projectId), eq(evaluationRuns.id, runId)))
    .for("share", { of: evaluationRuns });
  return run;
}

export async function selectEvaluationResults(db: QueryDatabase, runIds: string[]) {
  const results = await db
    .select({ ...getTableColumns(evaluationResults), caseId: evaluationTestCases.caseId })
    .from(evaluationResults)
    .innerJoin(evaluationTestCases, eq(evaluationTestCases.id, evaluationResults.testCaseId))
    .where(inArray(evaluationResults.evaluationRunId, runIds))
    .orderBy(evaluationResults.evaluationRunId, asc(evaluationTestCases.position));
  return attachReviews(db, results);
}

export async function selectEvaluationResultMetrics(db: QueryDatabase, runIds: string[]) {
  const results = await db
    .select({
      id: evaluationResults.id,
      evaluationRunId: evaluationResults.evaluationRunId,
      status: evaluationResults.status,
      metrics: evaluationResults.metrics,
      telemetry: evaluationResults.telemetry,
    })
    .from(evaluationResults)
    .innerJoin(evaluationTestCases, eq(evaluationTestCases.id, evaluationResults.testCaseId))
    .where(inArray(evaluationResults.evaluationRunId, runIds))
    .orderBy(evaluationResults.evaluationRunId, evaluationTestCases.position);
  return attachReviews(db, results);
}

export async function selectEvaluationCaseResults(
  db: QueryDatabase,
  datasetVersionId: string,
  runIds: string[],
) {
  const results = await db
    .select({
      evaluationRunId: evaluationResults.evaluationRunId,
      testCaseId: evaluationResults.testCaseId,
      id: evaluationResults.id,
      pipelineRunId: evaluationResults.pipelineRunId,
      status: evaluationResults.status,
      failureCode: evaluationResults.failureCode,
      metrics: evaluationResults.metrics,
    })
    .from(evaluationResults)
    .innerJoin(evaluationTestCases, eq(evaluationTestCases.id, evaluationResults.testCaseId))
    .where(
      and(
        inArray(evaluationResults.evaluationRunId, runIds),
        eq(evaluationTestCases.datasetVersionId, datasetVersionId),
      ),
    );
  return attachReviews(db, results);
}

export async function invalidateEvaluationRunsForDocuments(
  db: QueryDatabase,
  versionIds: string[],
) {
  const affectedIndexes = db
    .select({ id: indexVersionMembers.indexVersionId })
    .from(indexVersionMembers)
    .innerJoin(
      documentIngestionRuns,
      eq(documentIngestionRuns.id, indexVersionMembers.ingestionRunId),
    )
    .where(inArray(documentIngestionRuns.documentVersionId, versionIds));
  const affectedDatasets = db
    .select({ id: evaluationTestCases.datasetVersionId })
    .from(evaluationTestCases)
    .innerJoin(
      evaluationTestCaseSources,
      eq(evaluationTestCaseSources.testCaseId, evaluationTestCases.id),
    )
    .where(inArray(evaluationTestCaseSources.documentVersionId, versionIds));
  const failureCode = "EVALUATION_SOURCES_UNAVAILABLE";
  const invalidated = await db
    .update(evaluationRuns)
    .set({
      redactedAt: now,
      status: sql`CASE WHEN ${running} THEN 'failed' ELSE ${evaluationRuns.status} END`,
      failureCode: sql`CASE WHEN ${running} THEN ${failureCode} ELSE ${evaluationRuns.failureCode} END`,
      finishedAt: sql`CASE WHEN ${running} THEN ${now} ELSE ${evaluationRuns.finishedAt} END`,
    })
    .where(
      and(
        isNull(evaluationRuns.redactedAt),
        or(
          inArray(evaluationRuns.indexVersionId, affectedIndexes),
          inArray(evaluationRuns.datasetVersionId, affectedDatasets),
        ),
      ),
    )
    .returning({ id: evaluationRuns.id });
  const runIds = invalidated.map(({ id }) => id);
  if (runIds.length === 0) return;
  await closeOpenCases(db, runIds, failureCode);
  await deleteRunReviews(db, runIds);
  await db
    .update(evaluationResults)
    .set({ generation: null, metrics: null, telemetry: null })
    .where(inArray(evaluationResults.evaluationRunId, runIds));
}
