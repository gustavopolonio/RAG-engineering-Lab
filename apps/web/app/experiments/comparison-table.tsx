import type { ReactNode } from "react";
import type { ComparedRun, ExperimentComparison } from "./types";

const percent = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 1 });
const decimal = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const signed = new Intl.NumberFormat("en", { maximumFractionDigits: 2, signDisplay: "exceptZero" });
const currency = new Intl.NumberFormat("en", {
  style: "currency",
  currency: "USD",
  currencyDisplay: "code",
  maximumFractionDigits: 8,
});
const signedCurrency = new Intl.NumberFormat("en", {
  style: "currency",
  currency: "USD",
  currencyDisplay: "code",
  maximumFractionDigits: 8,
  signDisplay: "exceptZero",
});

function show(value: number | null | undefined, format: (value: number) => string) {
  return value == null ? "Unavailable" : format(value);
}

function MetricCell({
  value,
  coverage,
  coverageLabel,
  delta,
  format,
  formatDelta,
  lowerIsBetter = false,
}: {
  value: number | null | undefined;
  coverage?: number | null;
  coverageLabel?: string;
  delta?: number | null;
  format: (value: number) => string;
  formatDelta: (value: number) => string;
  lowerIsBetter?: boolean;
}) {
  const direction =
    delta == null || delta === 0 ? "neutral" : delta > 0 !== lowerIsBetter ? "better" : "worse";
  return (
    <div className="experiment-metric-cell">
      <strong>{show(value, format)}</strong>
      {delta != null && (
        <span className={`experiment-delta ${direction}`}>{formatDelta(delta)}</span>
      )}
      {coverage !== undefined && (
        <small>
          {coverageLabel ?? `${show(coverage, (value) => percent.format(value))} coverage`}
        </small>
      )}
    </div>
  );
}

type TableRow = { label: string; render: (run: ComparedRun) => ReactNode };

const percentValue = (value: number) => percent.format(value);
const percentDelta = (value: number) => signed.format(value * 100) + " pp";
const milliseconds = (value: number) => decimal.format(value) + " ms";
const millisecondsDelta = (value: number) => signed.format(value) + " ms";
const usd = (value: number) => currency.format(value);
const usdDelta = (value: number) => signedCurrency.format(value);
const count = (value: number) => decimal.format(value);
const countDelta = (value: number) => signed.format(value);

const qualityRows: TableRow[] = [
  {
    label: "Answer accuracy",
    render: ({ summary, deltaFromBaseline }) => (
      <MetricCell
        value={summary?.accuracy.accuracy}
        coverage={summary?.accuracy.coverage}
        delta={deltaFromBaseline?.accuracy}
        format={percentValue}
        formatDelta={percentDelta}
      />
    ),
  },
  {
    label: "Recall@K",
    render: ({ summary, deltaFromBaseline, topK }) => (
      <MetricCell
        value={summary?.recall.recall}
        coverage={summary?.recall.coverage}
        coverageLabel={
          summary
            ? `K = ${topK} · ${show(summary.recall.coverage, percentValue)} coverage`
            : undefined
        }
        delta={deltaFromBaseline?.recall}
        format={percentValue}
        formatDelta={percentDelta}
      />
    ),
  },
  {
    label: "Precision@K",
    render: ({ summary, deltaFromBaseline, topK }) => (
      <MetricCell
        value={summary?.precision.precision}
        coverage={summary?.precision.coverage}
        coverageLabel={
          summary
            ? `K = ${topK} · ${show(summary.precision.coverage, percentValue)} coverage`
            : undefined
        }
        delta={deltaFromBaseline?.precision}
        format={percentValue}
        formatDelta={percentDelta}
      />
    ),
  },
  {
    label: "Faithfulness",
    render: ({ summary, deltaFromBaseline }) => (
      <MetricCell
        value={summary?.faithfulness.faithfulness}
        coverage={summary?.faithfulness.coverage}
        delta={deltaFromBaseline?.faithfulness}
        format={percentValue}
        formatDelta={percentDelta}
      />
    ),
  },
  {
    label: "Safety violation rate",
    render: ({ summary, deltaFromBaseline }) => (
      <MetricCell
        value={summary?.safety.violationRate}
        coverage={summary?.safety.coverage}
        delta={deltaFromBaseline?.safetyViolationRate}
        format={percentValue}
        formatDelta={percentDelta}
        lowerIsBetter
      />
    ),
  },
];

const reviewedRows: TableRow[] = [
  {
    label: "Answer accuracy",
    render: ({ summary, deltaFromBaseline }) => (
      <ReviewedMetric
        value={summary?.reviewed.accuracy.accuracy}
        review={summary?.reviewed.accuracy}
        delta={deltaFromBaseline?.reviewed.accuracy}
      />
    ),
  },
  {
    label: "Faithfulness",
    render: ({ summary, deltaFromBaseline }) => (
      <ReviewedMetric
        value={summary?.reviewed.faithfulness.faithfulness}
        review={summary?.reviewed.faithfulness}
        delta={deltaFromBaseline?.reviewed.faithfulness}
      />
    ),
  },
  {
    label: "Safety violation rate",
    render: ({ summary, deltaFromBaseline }) => (
      <ReviewedMetric
        value={summary?.reviewed.safety.violationRate}
        review={summary?.reviewed.safety}
        delta={deltaFromBaseline?.reviewed.safetyViolationRate}
        lowerIsBetter
      />
    ),
  },
];

function ReviewedMetric({
  value,
  review,
  delta,
  lowerIsBetter,
}: {
  value?: number | null;
  review?: { reviewedCases: number; eligibleCases: number; reviewCoverage: number | null };
  delta?: number | null;
  lowerIsBetter?: boolean;
}) {
  return (
    <MetricCell
      value={value}
      coverage={review?.reviewCoverage}
      coverageLabel={
        review &&
        (review.eligibleCases
          ? `${review.reviewedCases}/${review.eligibleCases} reviewed · ${show(review.reviewCoverage, percentValue)}`
          : "No eligible judgments")
      }
      delta={delta}
      format={percentValue}
      formatDelta={percentDelta}
      lowerIsBetter={lowerIsBetter}
    />
  );
}

function latencyRow(
  label: string,
  field: "averageMs" | "p50Ms" | "p95Ms",
  difference: "averagePipelineLatencyMs" | "p50PipelineLatencyMs" | "p95PipelineLatencyMs",
): TableRow {
  return {
    label,
    render: ({ summary, deltaFromBaseline }) => (
      <MetricCell
        value={summary?.pipelineLatency[field]}
        coverage={summary?.pipelineLatency.coverage}
        coverageLabel={
          summary
            ? `${summary.pipelineLatency.measuredCases}/${summary.totalCases} cases measured`
            : undefined
        }
        delta={deltaFromBaseline?.[difference]}
        format={milliseconds}
        formatDelta={millisecondsDelta}
        lowerIsBetter
      />
    ),
  };
}

const performanceRows: TableRow[] = [
  {
    label: "Pipeline error rate",
    render: ({ summary, deltaFromBaseline }) => (
      <MetricCell
        value={summary?.errorRate.rate}
        coverage={summary?.errorRate.coverage}
        coverageLabel={
          summary
            ? `${summary.failedCases}/${summary.errorRate.attemptedCases} failed · ${show(summary.errorRate.coverage, percentValue)} coverage`
            : undefined
        }
        delta={deltaFromBaseline?.errorRate}
        format={percentValue}
        formatDelta={percentDelta}
        lowerIsBetter
      />
    ),
  },
  latencyRow("Average pipeline latency", "averageMs", "averagePipelineLatencyMs"),
  latencyRow("Pipeline latency P50", "p50Ms", "p50PipelineLatencyMs"),
  latencyRow("Pipeline latency P95", "p95Ms", "p95PipelineLatencyMs"),
  {
    label: "Total estimated cost",
    render: ({ summary, deltaFromBaseline }) => (
      <MetricCell
        value={summary?.telemetry?.total.estimatedCost?.amount}
        delta={deltaFromBaseline?.estimatedCostUsd}
        format={usd}
        formatDelta={usdDelta}
        lowerIsBetter
      />
    ),
  },
  {
    label: "Pipeline cost",
    render: ({ summary, deltaFromBaseline }) => (
      <MetricCell
        value={summary?.telemetry?.pipeline.estimatedCost?.amount}
        delta={deltaFromBaseline?.pipelineEstimatedCostUsd}
        format={usd}
        formatDelta={usdDelta}
        lowerIsBetter
      />
    ),
  },
  {
    label: "Judge cost",
    render: ({ summary, deltaFromBaseline }) => (
      <MetricCell
        value={summary?.telemetry?.judges.estimatedCost?.amount}
        delta={deltaFromBaseline?.judgeEstimatedCostUsd}
        format={usd}
        formatDelta={usdDelta}
        lowerIsBetter
      />
    ),
  },
  {
    label: "Input tokens",
    render: ({ summary, deltaFromBaseline }) => (
      <MetricCell
        value={summary?.telemetry?.total.inputTokens}
        delta={deltaFromBaseline?.inputTokens}
        format={count}
        formatDelta={countDelta}
        lowerIsBetter
      />
    ),
  },
  {
    label: "Output tokens",
    render: ({ summary, deltaFromBaseline }) => (
      <MetricCell
        value={summary?.telemetry?.total.outputTokens}
        delta={deltaFromBaseline?.outputTokens}
        format={count}
        formatDelta={countDelta}
        lowerIsBetter
      />
    ),
  },
];

const configurationRows: TableRow[] = [
  { label: "Top K", render: (run) => run.topK },
  {
    label: "Minimum similarity",
    render: ({ configuration }) => configuration.retrieval?.minSimilarity ?? "None",
  },
  {
    label: "Generation model",
    render: ({ configuration }) => configuration.generation?.model ?? "Unavailable",
  },
  {
    label: "Embedding model",
    render: ({ configuration }) =>
      configuration.embedding
        ? `${configuration.embedding.model} · ${configuration.embedding.dimensions} dimensions`
        : "Unavailable",
  },
  {
    label: "Chunking size / overlap",
    render: ({ configuration }) => {
      const chunking = configuration.chunking;
      if (!chunking) return "Unavailable";
      const variants = "variants" in chunking ? chunking.variants : [chunking];
      return variants.length
        ? variants
            .map(({ sizeTokens, overlapTokens }) => `${sizeTokens} / ${overlapTokens}`)
            .join(", ") + " tokens"
        : "Unavailable";
    },
  },
  {
    label: "Prompt instructions",
    render: ({ configuration }) => {
      if (!configuration.prompt) return "Unavailable";
      return configuration.prompt.customInstructions ? "Custom" : "Default";
    },
  },
];

function TableSection({
  title,
  rows,
  runs,
}: {
  title: string;
  rows: TableRow[];
  runs: ComparedRun[];
}) {
  return (
    <tbody>
      <tr className="experiment-table-section">
        <th colSpan={runs.length + 1} scope="rowgroup">
          {title}
        </th>
      </tr>
      {rows.map(({ label, render }) => (
        <tr key={label}>
          <th scope="row">{label}</th>
          {runs.map((run) => (
            <td key={run.runId}>{render(run)}</td>
          ))}
        </tr>
      ))}
    </tbody>
  );
}

export function ComparisonTable({
  comparison,
  onBaselineChange,
}: {
  comparison: ExperimentComparison;
  onBaselineChange: (id: string) => void;
}) {
  const { runs } = comparison;
  return (
    <div
      className="experiment-table-scroll"
      tabIndex={0}
      role="region"
      aria-label="Pipeline comparison"
    >
      <table className="experiment-comparison-table">
        <caption className="sr-only">
          Pipeline quality, cost, latency and configuration compared to the selected baseline
        </caption>
        <thead>
          <tr>
            <th scope="col">Metric</th>
            {runs.map((run) => {
              const isBaseline = run.runId === comparison.baselineRunId;
              return (
                <th
                  scope="col"
                  key={run.runId}
                  className={isBaseline ? "experiment-baseline-heading" : undefined}
                >
                  <div className="experiment-column-heading">
                    <strong>{run.pipelineName}</strong>
                    <span>Version {run.version}</span>
                    <span
                      className={`status ${run.redactedAt || run.status === "failed" ? "failed" : run.status === "running" ? "processing" : "ready"}`}
                    >
                      {run.redactedAt ? "Evidence unavailable" : run.status}
                    </span>
                    {isBaseline ? (
                      <span className="experiment-baseline-label">Baseline</span>
                    ) : (
                      <button
                        className="text-button"
                        type="button"
                        onClick={() => onBaselineChange(run.runId)}
                        aria-label={`Use ${run.pipelineName} version ${run.version} as baseline`}
                      >
                        Use as baseline
                      </button>
                    )}
                    {run.summary && (
                      <small>
                        {run.summary.completedCases}/{run.summary.totalCases} cases completed
                      </small>
                    )}
                    {run.summary &&
                      (run.summary.failedCases > 0 || run.summary.notRunCases > 0) && (
                        <small>
                          {run.summary.failedCases} failed · {run.summary.notRunCases} not run
                        </small>
                      )}
                    {run.summary && run.summary.scorerFailures > 0 && (
                      <small>
                        {run.summary.scorerFailures} scorer{" "}
                        {run.summary.scorerFailures === 1 ? "failure" : "failures"}
                      </small>
                    )}
                    {!isBaseline && !!run.changedConfigurationSections?.length && (
                      <small>Changed: {run.changedConfigurationSections.join(", ")}</small>
                    )}
                  </div>
                </th>
              );
            })}
          </tr>
        </thead>
        <TableSection title="Quality · automated" rows={qualityRows} runs={runs} />
        <TableSection title="Quality · human-reviewed" rows={reviewedRows} runs={runs} />
        <TableSection title="Reliability, latency and cost" rows={performanceRows} runs={runs} />
        <TableSection title="Configuration" rows={configurationRows} runs={runs} />
      </table>
    </div>
  );
}
