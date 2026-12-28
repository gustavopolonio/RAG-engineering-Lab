import type { Database, QueryDatabase } from "../../db/client.ts";
import type { evaluationResults } from "../../db/schema.ts";
import { ApiError } from "../../http/errors.ts";
import { findProject } from "../projects/queries.ts";
import { readProjectId } from "../projects/validation.ts";
import type { createEvaluationCaseService } from "./case.service.ts";
import {
  findEvaluationRun,
  finishEvaluationRun,
  interruptExpiredEvaluationRuns,
  lockEvaluationRun,
  selectEvaluationResults,
  selectEvaluationRuns,
  skipPendingCases,
  updateEvaluationCase,
} from "./run.queries.ts";
import { summarizeEvaluationRun, withPrecision } from "./summary.ts";
import { readEvaluationRunId } from "./validation.ts";

type CaseResult = Awaited<ReturnType<ReturnType<typeof createEvaluationCaseService>>>;

async function requireRunningEvaluation(db: QueryDatabase, runId: string) {
  const run = await lockEvaluationRun(db, runId);
  if (run?.redactedAt) {
    throw new ApiError(
      409,
      "EVALUATION_SOURCES_UNAVAILABLE",
      "Evaluation sources are unavailable.",
    );
  }
  if (run?.status !== "running" || run.expired) {
    throw new ApiError(409, "EVALUATION_RUN_INTERRUPTED", "The evaluation run was interrupted.");
  }
}

export function assertEvaluationActive(db: Database, runId: string) {
  return db.transaction((tx) => requireRunningEvaluation(tx, runId));
}

function changeCase(
  db: Database,
  runId: string,
  testCaseId: string,
  expectedStatus: "pending" | "running",
  values: Partial<typeof evaluationResults.$inferInsert>,
) {
  return db.transaction(async (tx) => {
    await requireRunningEvaluation(tx, runId);
    if (!(await updateEvaluationCase(tx, runId, testCaseId, expectedStatus, values))) {
      throw new ApiError(
        409,
        "EVALUATION_CASE_INTERRUPTED",
        "The evaluation case was interrupted.",
      );
    }
  });
}

export function startEvaluationCase(db: Database, runId: string, testCaseId: string) {
  return changeCase(db, runId, testCaseId, "pending", {
    status: "running",
    startedAt: new Date(),
  });
}

export function linkEvaluationPipelineRun(
  db: Database,
  runId: string,
  testCaseId: string,
  pipelineRunId: string,
) {
  return changeCase(db, runId, testCaseId, "running", { pipelineRunId });
}

export function saveEvaluationCase(db: Database, runId: string, result: CaseResult) {
  return changeCase(db, runId, result.testCaseId, "running", {
    pipelineRunId: result.pipelineRunId,
    status: result.status,
    failureCode: result.status === "execution_failed" ? result.failureCode : null,
    generation: result.generation,
    metrics: result.metrics,
    telemetry: result.telemetry,
    finishedAt: new Date(),
  });
}

export function completeEvaluationBatch(db: Database, runId: string) {
  return db.transaction(async (tx) => {
    await requireRunningEvaluation(tx, runId);
    const skipped = await skipPendingCases(tx, [runId], "EVALUATION_BATCH_TIMEOUT");
    await finishEvaluationRun(
      tx,
      runId,
      skipped.length > 0 ? "EVALUATION_BATCH_TIMEOUT" : undefined,
    );
  });
}

export function failEvaluationBatch(db: Database, runId: string, error: unknown) {
  return db.transaction((tx) =>
    finishEvaluationRun(
      tx,
      runId,
      error instanceof ApiError ? error.code : "EVALUATION_RUN_FAILED",
    ),
  );
}

export function describeRun({
  id,
  ...run
}: Awaited<ReturnType<typeof selectEvaluationRuns>>[number]) {
  return {
    runId: id,
    ...run,
    durationMs: run.finishedAt
      ? Math.max(0, run.finishedAt.getTime() - run.startedAt.getTime())
      : null,
  };
}

export function listEvaluationRuns(db: Database, project: string) {
  const projectId = readProjectId(project);
  return db.transaction(async (tx) => {
    if (!(await findProject(tx, projectId))) {
      throw new ApiError(404, "PROJECT_NOT_FOUND", "Project not found.");
    }
    await interruptExpiredEvaluationRuns(tx, projectId);
    return (await selectEvaluationRuns(tx, projectId)).map(describeRun);
  });
}

export function getEvaluationRun(db: Database, project: string, id: string) {
  const projectId = readProjectId(project);
  const runId = readEvaluationRunId(id);
  return db.transaction(async (tx) => {
    await interruptExpiredEvaluationRuns(tx, projectId);
    const run = await findEvaluationRun(tx, projectId, runId);
    if (!run) throw new ApiError(404, "EVALUATION_RUN_NOT_FOUND", "Evaluation run not found.");
    const cases = (await selectEvaluationResults(tx, [runId])).map(withPrecision);
    return {
      ...describeRun(run),
      cases,
      summary: summarizeEvaluationRun(run, cases),
    };
  });
}
