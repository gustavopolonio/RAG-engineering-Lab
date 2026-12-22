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

export function summarizePipelineLatency(
  results: readonly Pick<SummaryCase, "status" | "telemetry">[],
) {
  let totalMs = 0;
  let measuredCases = 0;
  for (const { status, telemetry } of results) {
    const latency = telemetry?.pipeline.latencyMs;
    if (
      status === "completed" &&
      typeof latency === "number" &&
      Number.isFinite(latency) &&
      latency >= 0
    ) {
      totalMs += latency;
      measuredCases++;
    }
  }
  return {
    averageMs: measuredCases > 0 ? totalMs / measuredCases : null,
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
  const unknownTelemetry = results.some(
    ({ status, telemetry }) => status === "execution_failed" && telemetry === null,
  );
  return {
    totalCases: results.length,
    completedCases: results.length - failedCases - notRunCases,
    failedCases,
    notRunCases,
    accuracy: summarizeAnswerAccuracy(scores.map(({ accuracy }) => accuracy)),
    recall: summarizeRetrievalRecallAtK(
      run.topK,
      scores.map(({ recall }) => recall),
    ),
    precision: summarizeRetrievalPrecisionAtK(
      run.topK,
      scores.map(({ precision }) => precision),
    ),
    faithfulness: summarizeFaithfulness(scores.map(({ faithfulness }) => faithfulness)),
    safety: summarizeSafetyViolations(scores.map(({ safety }) => safety)),
    pipelineLatency: summarizePipelineLatency(results),
    telemetry: unknownTelemetry
      ? null
      : summarizeBatchTelemetry(
          results.flatMap(({ telemetry }) => (telemetry === null ? [] : [telemetry])),
        ),
  };
}
