import { isDeepStrictEqual } from "node:util";
import type { summarizeEvaluationRun } from "../evaluation/summary.ts";

type EvaluationSummary = ReturnType<typeof summarizeEvaluationRun>;
type EstimatedCost = { amount: number; currency: string } | null | undefined;

function difference(value: number | null | undefined, baseline: number | null | undefined) {
  return typeof value === "number" && typeof baseline === "number" ? value - baseline : null;
}

function costDifference(value: EstimatedCost, baseline: EstimatedCost) {
  return value?.currency === "USD" && baseline?.currency === "USD"
    ? difference(value.amount, baseline.amount)
    : null;
}

export function compareEvaluationSummaries(
  candidate: EvaluationSummary,
  baseline: EvaluationSummary,
) {
  if (!candidate || !baseline) return null;
  return {
    accuracy: difference(candidate.accuracy.accuracy, baseline.accuracy.accuracy),
    recall: difference(candidate.recall.recall, baseline.recall.recall),
    precision: difference(candidate.precision.precision, baseline.precision.precision),
    faithfulness: difference(
      candidate.faithfulness.faithfulness,
      baseline.faithfulness.faithfulness,
    ),
    safetyViolationRate: difference(candidate.safety.violationRate, baseline.safety.violationRate),
    reviewed: {
      accuracy: difference(
        candidate.reviewed.accuracy.accuracy,
        baseline.reviewed.accuracy.accuracy,
      ),
      faithfulness: difference(
        candidate.reviewed.faithfulness.faithfulness,
        baseline.reviewed.faithfulness.faithfulness,
      ),
      safetyViolationRate: difference(
        candidate.reviewed.safety.violationRate,
        baseline.reviewed.safety.violationRate,
      ),
    },
    errorRate: difference(candidate.errorRate.rate, baseline.errorRate.rate),
    averagePipelineLatencyMs: difference(
      candidate.pipelineLatency.averageMs,
      baseline.pipelineLatency.averageMs,
    ),
    p50PipelineLatencyMs: difference(
      candidate.pipelineLatency.p50Ms,
      baseline.pipelineLatency.p50Ms,
    ),
    p95PipelineLatencyMs: difference(
      candidate.pipelineLatency.p95Ms,
      baseline.pipelineLatency.p95Ms,
    ),
    coverage: {
      accuracy: difference(candidate.accuracy.coverage, baseline.accuracy.coverage),
      recall: difference(candidate.recall.coverage, baseline.recall.coverage),
      precision: difference(candidate.precision.coverage, baseline.precision.coverage),
      faithfulness: difference(candidate.faithfulness.coverage, baseline.faithfulness.coverage),
      safety: difference(candidate.safety.coverage, baseline.safety.coverage),
      errorRate: difference(candidate.errorRate.coverage, baseline.errorRate.coverage),
      pipelineLatency: difference(
        candidate.pipelineLatency.coverage,
        baseline.pipelineLatency.coverage,
      ),
    },
    inputTokens: difference(
      candidate.telemetry?.total.inputTokens,
      baseline.telemetry?.total.inputTokens,
    ),
    outputTokens: difference(
      candidate.telemetry?.total.outputTokens,
      baseline.telemetry?.total.outputTokens,
    ),
    estimatedCostUsd: costDifference(
      candidate.telemetry?.total.estimatedCost,
      baseline.telemetry?.total.estimatedCost,
    ),
    pipelineEstimatedCostUsd: costDifference(
      candidate.telemetry?.pipeline.estimatedCost,
      baseline.telemetry?.pipeline.estimatedCost,
    ),
    judgeEstimatedCostUsd: costDifference(
      candidate.telemetry?.judges.estimatedCost,
      baseline.telemetry?.judges.estimatedCost,
    ),
  };
}

function isConfigurationObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function changedConfigurationSections(candidate: unknown, baseline: unknown) {
  if (!isConfigurationObject(candidate) || !isConfigurationObject(baseline)) return null;
  const sections = new Set([...Object.keys(candidate), ...Object.keys(baseline)]);
  return [...sections]
    .filter((section) => !isDeepStrictEqual(candidate[section], baseline[section]))
    .sort();
}
