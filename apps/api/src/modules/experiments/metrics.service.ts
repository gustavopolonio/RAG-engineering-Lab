import type { Database, QueryDatabase } from "../../db/client.ts";
import { selectEvaluationResultMetrics } from "../evaluation/run.queries.ts";
import { describeRun } from "../evaluation/run.service.ts";
import {
  canSummarizeEvaluationRun,
  summarizeEvaluationRun,
  withPrecision,
} from "../evaluation/summary.ts";
import { readProjectId } from "../projects/validation.ts";
import { requireExperimentExecutionRuns } from "./run.service.ts";
import { readExperimentExecutionId, readExperimentId } from "./validation.ts";

export async function readExperimentExecutionMetrics(
  tx: QueryDatabase,
  projectId: string,
  experimentId: string,
  experimentExecutionId: string,
) {
  const execution = await requireExperimentExecutionRuns(
    tx,
    projectId,
    experimentId,
    experimentExecutionId,
  );
  const { runs } = execution;
  const runIds = runs.filter(canSummarizeEvaluationRun).map(({ id }) => id);
  const results = await selectEvaluationResultMetrics(tx, runIds);
  return summarizeExperimentExecution(execution, groupResultsByRun(results));
}

export function groupResultsByRun<T extends { evaluationRunId: string }>(results: T[]) {
  const resultsByRun = new Map<string, T[]>();
  for (const result of results) {
    const group = resultsByRun.get(result.evaluationRunId) ?? [];
    group.push(result);
    resultsByRun.set(result.evaluationRunId, group);
  }
  return resultsByRun;
}

export function summarizeExperimentExecution(
  execution: Awaited<ReturnType<typeof requireExperimentExecutionRuns>>,
  resultsByRun: Map<string, Awaited<ReturnType<typeof selectEvaluationResultMetrics>>>,
) {
  return {
    ...execution,
    runs: execution.runs.map((run) => ({
      ...describeRun(run),
      summary: summarizeEvaluationRun(run, (resultsByRun.get(run.id) ?? []).map(withPrecision)),
    })),
  };
}

export function getExperimentExecutionMetrics(
  db: Database,
  project: string,
  id: string,
  execution: string,
) {
  const projectId = readProjectId(project);
  const experimentId = readExperimentId(id);
  const experimentExecutionId = readExperimentExecutionId(execution);
  return db.transaction((tx) =>
    readExperimentExecutionMetrics(tx, projectId, experimentId, experimentExecutionId),
  );
}
