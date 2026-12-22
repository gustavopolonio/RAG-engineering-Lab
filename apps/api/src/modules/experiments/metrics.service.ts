import type { Database, QueryDatabase } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import {
  interruptExpiredEvaluationRuns,
  selectEvaluationResultMetrics,
  selectEvaluationRuns,
} from "../evaluation/run.queries.ts";
import { describeRun } from "../evaluation/run.service.ts";
import {
  canSummarizeEvaluationRun,
  summarizeEvaluationRun,
  withPrecision,
} from "../evaluation/summary.ts";
import { readProjectId } from "../projects/validation.ts";
import { requireExperiment } from "./service.ts";
import { readExperimentExecutionId, readExperimentId } from "./validation.ts";

export async function readExperimentExecutionMetrics(
  tx: QueryDatabase,
  projectId: string,
  experimentId: string,
  experimentExecutionId: string,
) {
  const experiment = await requireExperiment(tx, projectId, experimentId);
  await interruptExpiredEvaluationRuns(tx, projectId);
  // Keep run state and metric evidence consistent with concurrent redaction and completion.
  const runs = await selectEvaluationRuns(
    tx,
    projectId,
    { experimentId, experimentExecutionId },
    "share",
  );
  if (runs.length === 0) {
    throw new ApiError(404, "EXPERIMENT_EXECUTION_NOT_FOUND", "Experiment execution not found.");
  }
  const runIds = runs.filter(canSummarizeEvaluationRun).map(({ id }) => id);
  const results = await selectEvaluationResultMetrics(tx, runIds);
  type Result = (typeof results)[number];
  const resultsByRun = new Map<string, Result[]>();
  for (const result of results) {
    const group = resultsByRun.get(result.evaluationRunId) ?? [];
    group.push(result);
    resultsByRun.set(result.evaluationRunId, group);
  }

  return {
    experimentId: experiment.id,
    experimentExecutionId,
    datasetVersionId: runs[0].datasetVersionId,
    runs: runs.map((run) => ({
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
