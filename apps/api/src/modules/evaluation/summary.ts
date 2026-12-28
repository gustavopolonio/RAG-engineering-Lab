import type { evaluationResults, evaluationRuns } from "../../db/schema.ts";
import { summarizeAnswerAccuracy } from "./answer-accuracy.ts";
import type { EvaluationMetrics, StoredEvaluationMetrics } from "./contracts.ts";
import { summarizeFaithfulness } from "./faithfulness.ts";
import {
  scoreRetrievalPrecisionAtK,
  summarizeRetrievalPrecisionAtK,
} from "./retrieval-precision.ts";
import { summarizeRetrievalRecallAtK } from "./retrieval-recall.ts";
import { summarizeSafetyViolations } from "./safety.ts";
import { summarizeBatchTelemetry } from "./telemetry.ts";

type SummaryRun = Pick<typeof evaluationRuns.$inferSelect, "status" | "redactedAt" | "topK">;
type SummaryCase = Pick<typeof evaluationResults.$inferSelect, "status" | "telemetry"> & {
  metrics: EvaluationMetrics | null;
};

export function withPrecision<T extends { metrics: StoredEvaluationMetrics | null }>({
  metrics,
  ...result
}: T) {
  return {
    ...result,
    metrics: metrics
      ? {
          ...metrics,
          precision:
            metrics.precision ??
            scoreRetrievalPrecisionAtK(
              metrics.recall.evidence.expectedDocumentVersionIds,
              metrics.recall.evidence.rankedChunks,
              metrics.recall.topK,
            ),
        }
      : null,
  };
}

export function canSummarizeEvaluationRun(run: SummaryRun) {
  return run.redactedAt === null && run.status !== "running";
}

function latencyPercentile(sortedMs: readonly number[], percentile: 50 | 95) {
  if (sortedMs.length === 0) return null;
  // Zero-based rank in hundredths keeps the interpolation weights exact.
  const rank = (sortedMs.length - 1) * percentile;
  const lower = Math.floor(rank / 100);
  const weight = rank % 100;
  if (weight === 0) return sortedMs[lower];
  return sortedMs[lower] + ((sortedMs[lower + 1] - sortedMs[lower]) * weight) / 100;
}

export function summarizePipelineLatency(
  results: readonly Pick<SummaryCase, "status" | "telemetry">[],
) {
  let totalMs = 0;
  const latencies: number[] = [];
  for (const { status, telemetry } of results) {
    const latency = telemetry?.pipeline.latencyMs;
    if (
      status === "completed" &&
      typeof latency === "number" &&
      Number.isFinite(latency) &&
      latency >= 0
    ) {
      totalMs += latency;
      latencies.push(latency);
    }
  }
  latencies.sort((a, b) => a - b);
  const measuredCases = latencies.length;
  return {
    averageMs: measuredCases > 0 ? totalMs / measuredCases : null,
    p50Ms: latencyPercentile(latencies, 50),
    p95Ms: latencyPercentile(latencies, 95),
    measuredCases,
    coverage: results.length > 0 ? measuredCases / results.length : null,
  };
}

export function summarizeEvaluationRun(run: SummaryRun, results: readonly SummaryCase[]) {
  if (!canSummarizeEvaluationRun(run)) return null;

  const scores = results.map(({ status, metrics }) => {
    if (status === "completed" && metrics) return metrics;
    if (status !== "execution_failed" && status !== "not_run") {
      throw new Error("The saved evaluation result is incomplete.");
    }
    const missing = { status };
    return {
      accuracy: missing,
      recall: missing,
      precision: missing,
      faithfulness: missing,
      safety: missing,
    };
  });
  const failedCases = results.filter(({ status }) => status === "execution_failed").length;
  const notRunCases = results.filter(({ status }) => status === "not_run").length;
  const attemptedCases = results.length - notRunCases;
  const accuracy = summarizeAnswerAccuracy(scores.map(({ accuracy }) => accuracy));
  const faithfulness = summarizeFaithfulness(scores.map(({ faithfulness }) => faithfulness));
  const safety = summarizeSafetyViolations(scores.map(({ safety }) => safety));
  const unknownTelemetry = results.some(
    ({ status, telemetry }) => status === "execution_failed" && telemetry === null,
  );
  return {
    totalCases: results.length,
    completedCases: attemptedCases - failedCases,
    failedCases,
    notRunCases,
    errorRate: {
      rate: attemptedCases > 0 ? failedCases / attemptedCases : null,
      attemptedCases,
      coverage: results.length > 0 ? attemptedCases / results.length : null,
    },
    scorerFailures: accuracy.scorerFailures + faithfulness.scorerFailures + safety.scorerFailures,
    accuracy,
    recall: summarizeRetrievalRecallAtK(
      run.topK,
      scores.map(({ recall }) => recall),
    ),
    precision: summarizeRetrievalPrecisionAtK(
      run.topK,
      scores.map(({ precision }) => precision),
    ),
    faithfulness,
    safety,
    pipelineLatency: summarizePipelineLatency(results),
    telemetry: unknownTelemetry
      ? null
      : summarizeBatchTelemetry(
          results.flatMap(({ telemetry }) => (telemetry === null ? [] : [telemetry])),
        ),
  };
}
