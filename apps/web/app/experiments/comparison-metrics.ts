import { formatCost, formatCount, formatLatency, formatPercent } from "../ui/format";
import type { ComparedRun, ComparisonDelta, ComparisonSummary } from "./types";

export type ComparisonMetric = {
  label: string;
  lowerIsBetter?: boolean;
  format: (value: number) => string;
  value: (summary: ComparisonSummary, reviewed: boolean) => number | null | undefined;
  delta: (delta: ComparisonDelta, reviewed: boolean) => number | null;
  detail?: (summary: ComparisonSummary, run: ComparedRun, reviewed: boolean) => string | undefined;
};

const points = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });
const usd = (amount: number) => formatCost({ amount, currency: "USD" });

export function formatDelta({ format }: ComparisonMetric, delta: number) {
  const size = Math.abs(delta);
  const text = format === formatPercent ? points.format(size * 100) + " pp" : format(size);
  return (delta > 0 ? "+" : "−") + text;
}

function coverage(value: number | null) {
  return formatPercent(value) + " coverage";
}

function reviewCoverage(review: {
  eligibleCases: number;
  reviewedCases: number;
  reviewCoverage: number | null;
}) {
  if (!review.eligibleCases) return "No eligible judgments";
  return `${review.reviewedCases}/${review.eligibleCases} reviewed, ${formatPercent(review.reviewCoverage)}`;
}

export const accuracy: ComparisonMetric = {
  label: "Answer accuracy",
  format: formatPercent,
  value: (summary, reviewed) => (reviewed ? summary.reviewed : summary).accuracy.accuracy,
  delta: (delta, reviewed) => (reviewed ? delta.reviewed : delta).accuracy,
  detail: (summary, run, reviewed) =>
    reviewed ? reviewCoverage(summary.reviewed.accuracy) : coverage(summary.accuracy.coverage),
};

export const faithfulness: ComparisonMetric = {
  label: "Faithfulness",
  format: formatPercent,
  value: (summary, reviewed) => (reviewed ? summary.reviewed : summary).faithfulness.faithfulness,
  delta: (delta, reviewed) => (reviewed ? delta.reviewed : delta).faithfulness,
  detail: (summary, run, reviewed) =>
    reviewed
      ? reviewCoverage(summary.reviewed.faithfulness)
      : coverage(summary.faithfulness.coverage),
};

export const recall: ComparisonMetric = {
  label: "Recall@K",
  format: formatPercent,
  value: (summary) => summary.recall.recall,
  delta: (delta) => delta.recall,
  detail: (summary, run) => `K = ${run.topK}, ${coverage(summary.recall.coverage)}`,
};

export const precision: ComparisonMetric = {
  label: "Precision@K",
  format: formatPercent,
  value: (summary) => summary.precision.precision,
  delta: (delta) => delta.precision,
  detail: (summary, run) => `K = ${run.topK}, ${coverage(summary.precision.coverage)}`,
};

const safety: ComparisonMetric = {
  label: "Safety violation rate",
  lowerIsBetter: true,
  format: formatPercent,
  value: (summary, reviewed) => (reviewed ? summary.reviewed : summary).safety.violationRate,
  delta: (delta, reviewed) => (reviewed ? delta.reviewed : delta).safetyViolationRate,
  detail: (summary, run, reviewed) =>
    reviewed ? reviewCoverage(summary.reviewed.safety) : coverage(summary.safety.coverage),
};

const errorRate: ComparisonMetric = {
  label: "Pipeline error rate",
  lowerIsBetter: true,
  format: formatPercent,
  value: (summary) => summary.errorRate.rate,
  delta: (delta) => delta.errorRate,
  detail: (summary) =>
    `${summary.failedCases}/${summary.errorRate.attemptedCases} failed, ${coverage(summary.errorRate.coverage)}`,
};

function latency(
  label: string,
  field: "averageMs" | "p50Ms" | "p95Ms",
  difference: "averagePipelineLatencyMs" | "p50PipelineLatencyMs" | "p95PipelineLatencyMs",
  meaning?: string,
): ComparisonMetric {
  return {
    label,
    lowerIsBetter: true,
    format: formatLatency,
    value: (summary) => summary.pipelineLatency[field],
    delta: (delta) => delta[difference],
    detail: ({ pipelineLatency, totalCases }) =>
      meaning ?? `${pipelineLatency.measuredCases}/${totalCases} cases measured`,
  };
}

export const latencyP95 = latency(
  "Latency P95",
  "p95Ms",
  "p95PipelineLatencyMs",
  "Slowest 5% take longer",
);

export const pipelineCost: ComparisonMetric = {
  label: "Pipeline cost",
  lowerIsBetter: true,
  format: usd,
  value: (summary) => summary.telemetry?.pipeline.estimatedCost?.amount,
  delta: (delta) => delta.pipelineEstimatedCostUsd,
  detail: ({ completedCases, telemetry }) => {
    const amount = telemetry?.pipeline.estimatedCost?.amount;
    if (amount === undefined || !completedCases) return undefined;
    return usd(amount / completedCases) + " per completed case";
  },
};

function tokens(label: string, field: "inputTokens" | "outputTokens"): ComparisonMetric {
  return {
    label,
    lowerIsBetter: true,
    format: formatCount,
    value: (summary) => summary.telemetry?.total[field],
    delta: (delta) => delta[field],
    detail: ({ telemetry }) => {
      const pipeline = telemetry?.pipeline[field] ?? null;
      const judges = telemetry?.judges[field] ?? null;
      if (pipeline === null && judges === null) return undefined;
      return `Pipeline ${formatCount(pipeline)}, judges ${formatCount(judges)}`.replace(
        "Unavailable",
        "unavailable",
      );
    },
  };
}

export const metricGroups: { title: string; metrics: ComparisonMetric[] }[] = [
  { title: "Quality", metrics: [accuracy, faithfulness, recall, precision, safety] },
  {
    title: "Reliability and latency",
    metrics: [
      errorRate,
      latency("Average latency", "averageMs", "averagePipelineLatencyMs"),
      latency("Latency P50", "p50Ms", "p50PipelineLatencyMs", "Median"),
      latencyP95,
    ],
  },
  {
    title: "Cost and tokens",
    metrics: [
      {
        label: "Total estimated cost",
        lowerIsBetter: true,
        format: usd,
        value: (summary) => summary.telemetry?.total.estimatedCost?.amount,
        delta: (delta) => delta.estimatedCostUsd,
        detail: () => "Pipeline and judges",
      },
      pipelineCost,
      {
        label: "Judge cost",
        lowerIsBetter: true,
        format: usd,
        value: (summary) => summary.telemetry?.judges.estimatedCost?.amount,
        delta: (delta) => delta.judgeEstimatedCostUsd,
      },
      tokens("Input tokens", "inputTokens"),
      tokens("Output tokens", "outputTokens"),
    ],
  },
];
