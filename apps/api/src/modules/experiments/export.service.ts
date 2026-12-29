import type { Database } from "../../db/client.ts";
import { selectEvaluationCaseSummaries } from "../evaluation-datasets/case.queries.ts";
import { selectEvaluationResults } from "../evaluation/run.queries.ts";
import { withPrecision } from "../evaluation/summary.ts";
import { readProjectId } from "../projects/validation.ts";
import { compareExperimentRuns } from "./comparison.service.ts";
import { formatExperimentCsv } from "./export-csv.ts";
import { groupResultsByRun, summarizeExperimentExecution } from "./metrics.service.ts";
import { requireExperimentExecutionRuns } from "./run.service.ts";
import {
  readExperimentExecutionId,
  readExperimentExportQuery,
  readExperimentId,
} from "./validation.ts";

async function readExport(
  db: Database,
  projectId: string,
  experimentId: string,
  executionId: string,
  baselineRunId: string,
) {
  return db.transaction(async (tx) => {
    const execution = await requireExperimentExecutionRuns(
      tx,
      projectId,
      experimentId,
      executionId,
    );
    const results = await selectEvaluationResults(
      tx,
      execution.runs.map(({ id }) => id),
    );
    const resultsByRun = groupResultsByRun(results);
    const metrics = summarizeExperimentExecution(execution, resultsByRun);
    const comparison = await compareExperimentRuns(tx, projectId, metrics, baselineRunId);
    const cases = await selectEvaluationCaseSummaries(tx, execution.datasetVersionId);
    const casesById = new Map(cases.map((item) => [item.testCaseId, item]));
    return {
      ...comparison,
      runs: comparison.runs.map((run) => ({
        ...run,
        cases: (resultsByRun.get(run.runId) ?? []).map((result) => ({
          ...casesById.get(result.testCaseId),
          ...withPrecision(result),
          ...(run.redactedAt && { generation: null, metrics: null, telemetry: null, reviews: {} }),
        })),
      })),
    };
  });
}

export type ExperimentExport = Awaited<ReturnType<typeof readExport>>;

export async function exportExperimentExecution(
  db: Database,
  project: string,
  id: string,
  execution: string,
  query: unknown,
) {
  const projectId = readProjectId(project);
  const experimentId = readExperimentId(id);
  const executionId = readExperimentExecutionId(execution);
  const { format, baselineRunId } = readExperimentExportQuery(query);
  const report = await readExport(db, projectId, experimentId, executionId, baselineRunId);
  return {
    filename: `experiment-${executionId}.${format}`,
    contentType: format === "csv" ? "text/csv" : "application/json",
    content: format === "csv" ? formatExperimentCsv(report) : JSON.stringify(report, null, 2),
  };
}
