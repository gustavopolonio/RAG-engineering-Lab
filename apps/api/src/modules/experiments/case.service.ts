import type { Database } from "../../db/client.ts";
import { selectEvaluationCaseSummaries } from "../evaluation-datasets/case.queries.ts";
import type { EvaluationMetrics } from "../evaluation/contracts.ts";
import { selectEvaluationCaseResults } from "../evaluation/run.queries.ts";
import { describeRun } from "../evaluation/run.service.ts";
import { withPrecision } from "../evaluation/summary.ts";
import { readProjectId } from "../projects/validation.ts";
import { requireExperimentExecutionRuns } from "./run.service.ts";
import { readExperimentExecutionId, readExperimentId } from "./validation.ts";

function summarizeCaseMetrics(metrics: EvaluationMetrics | null) {
  if (!metrics) return null;
  const { accuracy, recall, precision, faithfulness, safety } = metrics;
  return {
    accuracy: { status: accuracy.status, score: accuracy.score },
    recall: { status: recall.status, score: recall.score },
    precision: { status: precision.status, score: precision.score },
    faithfulness: { status: faithfulness.status, score: faithfulness.score },
    safety: { status: safety.status, violation: safety.violation },
  };
}

export function listExperimentCaseResults(
  db: Database,
  project: string,
  id: string,
  execution: string,
) {
  const projectId = readProjectId(project);
  const experimentId = readExperimentId(id);
  const executionId = readExperimentExecutionId(execution);
  return db.transaction(async (tx) => {
    const saved = await requireExperimentExecutionRuns(tx, projectId, experimentId, executionId);
    const { datasetVersionId, runs } = saved;
    const cases = await selectEvaluationCaseSummaries(tx, datasetVersionId);
    const results = await selectEvaluationCaseResults(
      tx,
      datasetVersionId,
      runs.map(({ id }) => id),
    );
    type Result = (typeof results)[number];
    const resultsByCase = new Map<string, Map<string, Result>>();
    for (const result of results) {
      const byRun = resultsByCase.get(result.testCaseId) ?? new Map<string, Result>();
      byRun.set(result.evaluationRunId, result);
      resultsByCase.set(result.testCaseId, byRun);
    }

    return {
      ...saved,
      runs: runs.map(describeRun),
      cases: cases.map((testCase) => ({
        ...testCase,
        results: Object.fromEntries(
          runs.map((run) => {
            const result = resultsByCase.get(testCase.testCaseId)?.get(run.id);
            if (!result) return [run.id, null] as const;
            const { id: resultId, pipelineRunId, status, failureCode, reviews } = result;
            return [
              run.id,
              {
                resultId,
                pipelineRunId,
                status,
                failureCode,
                reviewVerdicts: run.redactedAt
                  ? {}
                  : {
                      accuracy: reviews.accuracy?.verdict,
                      faithfulness: reviews.faithfulness?.verdict,
                      safety: reviews.safety?.verdict,
                    },
                metrics: run.redactedAt
                  ? null
                  : summarizeCaseMetrics(withPrecision(result).metrics),
              },
            ] as const;
          }),
        ),
      })),
    };
  });
}
