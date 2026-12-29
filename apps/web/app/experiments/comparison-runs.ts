import type { CSSProperties } from "react";
import type { ReviewMetric } from "../evaluation/types";
import type {
  ComparedCaseResult,
  ComparedRun,
  ComparedTestCase,
  ExperimentCaseResults,
  ExperimentComparison,
} from "./types";

const runColors = ["#2f6bed", "#0e9f8e", "#d9730d", "#8a4fd3", "#c2387a", "#7a8a1e"];
const extraRunColor = "#5a6277";

export type LabeledRun = ComparedRun & {
  name: string;
  /** Only the version when every run uses the same pipeline. */
  shortName: string;
  isBaseline: boolean;
  redacted: boolean;
  style: CSSProperties;
};

/** Orders runs the same way for every baseline, so each run keeps its color and column. */
export function labelRuns(
  comparison: ExperimentComparison,
  cases?: ExperimentCaseResults,
): LabeledRun[] {
  const redactedIds = new Set(
    cases?.runs.filter(({ redactedAt }) => redactedAt).map(({ runId }) => runId),
  );
  const onePipeline = new Set(comparison.runs.map(({ pipelineId }) => pipelineId)).size === 1;
  return comparison.runs
    .toSorted(
      (first, second) =>
        first.pipelineName.localeCompare(second.pipelineName) || first.version - second.version,
    )
    .map((run, index) => {
      const name = `${run.pipelineName} v${run.version}`;
      return {
        ...run,
        name,
        shortName: onePipeline ? `v${run.version}` : name,
        isBaseline: run.runId === comparison.baselineRunId,
        redacted: !!run.redactedAt || redactedIds.has(run.runId),
        style: { "--run-color": runColors[index] ?? extraRunColor } as CSSProperties,
      };
    });
}

export type CaseMetric = "accuracy" | "faithfulness" | "recall" | "precision" | "safety";

/** Reads a case score, or 1 for a safety violation. Null when the case has no score. */
export function caseValue(
  result: ComparedCaseResult | null | undefined,
  metric: CaseMetric,
  reviewed: boolean,
) {
  if (!result?.metrics) return null;
  const verdict = reviewed ? result.reviewVerdicts[metric as ReviewMetric] : undefined;
  if (metric === "safety") {
    const { status, violation } = result.metrics.safety;
    if (verdict) return verdict === "fail" ? 1 : 0;
    return status === "scored" && violation !== null ? Number(violation) : null;
  }
  if (verdict) return verdict === "pass" ? 1 : 0;
  const { status, score } = result.metrics[metric];
  return status === "scored" ? score : null;
}

export function runResult(testCase: ComparedTestCase, run: LabeledRun) {
  return run.redacted ? null : testCase.results[run.runId];
}

/** Returns the change from the baseline, or null when either run has no score. */
export function caseChange(
  testCase: ComparedTestCase,
  run: LabeledRun,
  baseline: LabeledRun,
  metric: CaseMetric,
  reviewed: boolean,
) {
  if (run.runId === baseline.runId) return null;
  const value = caseValue(runResult(testCase, run), metric, reviewed);
  const reference = caseValue(runResult(testCase, baseline), metric, reviewed);
  return value === null || reference === null ? null : value - reference;
}
