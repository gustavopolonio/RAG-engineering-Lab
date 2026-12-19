import type { ProviderCall } from "../../ai/telemetry.ts";
import type { PipelineTelemetry } from "../generation/contracts.ts";

type JudgeCalls = Record<"accuracy" | "faithfulness" | "safety", readonly ProviderCall[]>;
type EstimatedCost = { amount: number; currency: string };

function sumMeasurements(values: readonly (number | undefined)[]) {
  let total = 0;
  for (const value of values) {
    if (value === undefined) return null;
    total += value;
  }
  return total;
}

function summarizeProviderCalls(calls: readonly ProviderCall[]) {
  const estimatedCost = calls.reduce<EstimatedCost | null>(
    (total, { telemetry }) => {
      const estimate = telemetry.estimatedCost;
      if (!total || !estimate || total.currency !== estimate.currency) return null;
      return { amount: total.amount + estimate.amount, currency: total.currency };
    },
    { amount: 0, currency: "USD" },
  );

  return {
    providerLatencyMs: sumMeasurements(calls.map(({ telemetry }) => telemetry.latencyMs)),
    inputTokens: sumMeasurements(calls.map(({ telemetry }) => telemetry.inputTokens)),
    outputTokens: sumMeasurements(calls.map(({ telemetry }) => telemetry.outputTokens)),
    estimatedCost,
  };
}

function describeProviderCalls(calls: readonly ProviderCall[]) {
  return { calls, ...summarizeProviderCalls(calls) };
}

export function summarizeEvaluationTelemetry(
  pipeline: Omit<PipelineTelemetry, "latencyMs"> & { latencyMs: number | null },
  judges: JudgeCalls,
) {
  const pipelineTotals = summarizeProviderCalls([
    ...pipeline.calls.queryEmbedding,
    ...pipeline.calls.generation,
  ]);
  const judgeTotals = summarizeProviderCalls([
    ...judges.accuracy,
    ...judges.faithfulness,
    ...judges.safety,
  ]);
  const totalEstimatedCost =
    pipelineTotals.estimatedCost && judgeTotals.estimatedCost
      ? {
          amount: pipelineTotals.estimatedCost.amount + judgeTotals.estimatedCost.amount,
          currency: pipelineTotals.estimatedCost.currency,
        }
      : null;
  return {
    pipeline: {
      latencyMs: pipeline.latencyMs,
      queryEmbedding: describeProviderCalls(pipeline.calls.queryEmbedding),
      generation: describeProviderCalls(pipeline.calls.generation),
      totals: pipelineTotals,
    },
    judges: {
      accuracy: describeProviderCalls(judges.accuracy),
      faithfulness: describeProviderCalls(judges.faithfulness),
      safety: describeProviderCalls(judges.safety),
      totals: judgeTotals,
    },
    totalEstimatedCost,
  };
}

export function summarizeBatchTelemetry(
  results: readonly ReturnType<typeof summarizeEvaluationTelemetry>[],
) {
  const pipelineCalls = results.flatMap(({ pipeline }) => [
    ...pipeline.queryEmbedding.calls,
    ...pipeline.generation.calls,
  ]);
  const judgeCalls = results.flatMap(({ judges }) => [
    ...judges.accuracy.calls,
    ...judges.faithfulness.calls,
    ...judges.safety.calls,
  ]);
  return {
    pipeline: summarizeProviderCalls(pipelineCalls),
    judges: summarizeProviderCalls(judgeCalls),
    total: summarizeProviderCalls([...pipelineCalls, ...judgeCalls]),
  };
}
