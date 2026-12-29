import type { ReactNode } from "react";
import { Chip, type Tone } from "../ui/feedback";
import { codeLabel, formatLatency, formatPercent } from "../ui/format";
import type { CaseFilter } from "./case-comparison";
import {
  accuracy,
  faithfulness,
  formatDelta,
  latencyP95,
  metricGroups,
  pipelineCost,
  precision,
  recall,
  type ComparisonMetric,
} from "./comparison-metrics";
import { caseChange, type LabeledRun } from "./comparison-runs";
import { QualityPlot } from "./quality-plot";
import type { ComparedTestCase } from "./types";

type OpenCases = (filter: CaseFilter, testCaseId?: string) => void;

export function ComparisonOverview({
  runs,
  baseline,
  reviewed,
  cases,
  onOpenCases,
}: {
  runs: LabeledRun[];
  baseline: LabeledRun;
  reviewed: boolean;
  cases?: ComparedTestCase[];
  onOpenCases: OpenCases;
}) {
  const scored = runs.some(({ summary }) => summary);
  return (
    <>
      <RunStrip runs={runs} />
      {scored && (
        <>
          <div className="metric-cards">
            <MetricCard metric={accuracy} runs={runs} reviewed={reviewed}>
              {scoredCases(runs, "accuracy")}
            </MetricCard>
            <MetricCard metric={faithfulness} runs={runs} reviewed={reviewed}>
              {scoredCases(runs, "faithfulness")}
            </MetricCard>
            <MetricCard metric={latencyP95} runs={runs} reviewed={reviewed}>
              P50:{" "}
              {runs
                .map(
                  (run) => `${run.shortName} ${formatLatency(run.summary?.pipelineLatency.p50Ms)}`,
                )
                .join(", ")}
            </MetricCard>
            <MetricCard metric={pipelineCost} runs={runs} reviewed={reviewed}>
              Total for the run, judge cost excluded
            </MetricCard>
          </div>
          <div className="columns even">
            <QualityPlot
              runs={runs}
              reviewed={reviewed}
              metrics={[accuracy, faithfulness, recall, precision]}
            />
            {cases && runs.length > 1 && (
              <ChangedQuestions
                runs={runs}
                baseline={baseline}
                reviewed={reviewed}
                cases={cases}
                onOpenCases={onOpenCases}
              />
            )}
          </div>
          {metricGroups.map(({ title, metrics }) => (
            <MetricTable
              key={title}
              title={title}
              metrics={metrics}
              runs={runs}
              reviewed={reviewed}
            />
          ))}
          <p className="muted footnote">
            Signed differences are relative to the baseline. Latency covers completed cases with a
            measured time. Human-reviewed scores use saved corrections and keep the original scores
            for other cases. Review coverage counts only scored LLM judgments.
          </p>
        </>
      )}
    </>
  );
}

function scoredCases(runs: LabeledRun[], metric: "accuracy" | "faithfulness") {
  return runs
    .map(({ shortName, summary }) =>
      summary
        ? `${shortName} ${formatPercent(summary[metric].coverage)}`
        : `${shortName} unavailable`,
    )
    .join(", ")
    .concat(" coverage");
}

function runStatus({ redacted, status }: LabeledRun): { label: string; tone: Tone } {
  if (redacted) return { label: "Evidence unavailable", tone: "red" };
  const tone = status === "completed" ? "green" : status === "running" ? "blue" : "red";
  return { label: codeLabel(status), tone };
}

function RunStrip({ runs }: { runs: LabeledRun[] }) {
  return (
    <section className="run-strip" aria-label="Pipeline runs">
      {runs.map((run) => {
        const { changedConfigurationSections: changed, failureCode, isBaseline, summary } = run;
        const status = runStatus(run);
        return (
          <div className="run-card small muted" key={run.runId}>
            <h2 className="run-name">
              <span className="dot" style={run.style} />
              {run.name}
              <span className="end">
                <Chip tone={status.tone}>{status.label}</Chip>
              </span>
            </h2>
            {summary ? (
              <p>
                {summary.completedCases}/{summary.totalCases} cases completed
                {(summary.failedCases > 0 || summary.notRunCases > 0) &&
                  `, ${summary.failedCases} failed, ${summary.notRunCases} not run`}
              </p>
            ) : (
              <p>
                {run.status === "running"
                  ? "Scores appear when the run ends"
                  : "Scores unavailable"}
              </p>
            )}
            {!!summary?.scorerFailures && (
              <p className="danger-text">
                {summary.scorerFailures} scorer{" "}
                {summary.scorerFailures === 1 ? "failure" : "failures"}
              </p>
            )}
            {failureCode && (
              <p>
                <code>{failureCode}</code>
              </p>
            )}
            <p>
              {isBaseline
                ? "Baseline"
                : changed === null
                  ? "Configuration changes unavailable"
                  : "Changed: " + (changed.join(", ") || "nothing")}
            </p>
          </div>
        );
      })}
    </section>
  );
}

function DeltaChip({
  metric,
  run,
  reviewed,
}: {
  metric: ComparisonMetric;
  run: LabeledRun;
  reviewed: boolean;
}) {
  if (run.isBaseline) return <span className="chip tiny">Baseline</span>;
  const delta = run.deltaFromBaseline && metric.delta(run.deltaFromBaseline, reviewed);
  if (delta == null) return null;
  if (metric.format(Math.abs(delta)) === metric.format(0))
    return <span className="chip tiny">No change</span>;
  const better = delta > 0 !== !!metric.lowerIsBetter;
  return (
    <span className={"chip tiny " + (better ? "green" : "red")}>{formatDelta(metric, delta)}</span>
  );
}

function metricText(metric: ComparisonMetric, run: LabeledRun, reviewed: boolean) {
  const value = run.summary && metric.value(run.summary, reviewed);
  return value == null ? "Unavailable" : metric.format(value);
}

function MetricCard({
  metric,
  runs,
  reviewed,
  children,
}: {
  metric: ComparisonMetric;
  runs: LabeledRun[];
  reviewed: boolean;
  children: ReactNode;
}) {
  return (
    <section className="metric-card">
      <div>
        <h2>{metric.label}</h2>
        {runs.map((run) => (
          <div className="metric-line" key={run.runId}>
            <span className="dot" style={run.style} />
            <span>{run.shortName}</span>
            <strong>{metricText(metric, run, reviewed)}</strong>
            <span className="change">
              <DeltaChip metric={metric} run={run} reviewed={reviewed} />
            </span>
          </div>
        ))}
      </div>
      <p>{children}</p>
    </section>
  );
}

function MetricTable({
  title,
  metrics,
  runs,
  reviewed,
}: {
  title: string;
  metrics: ComparisonMetric[];
  runs: LabeledRun[];
  reviewed: boolean;
}) {
  return (
    <section className="table-frame" aria-label={title}>
      <h2 className="table-title">{title}</h2>
      <table className="data-table roomy equal">
        <thead>
          <tr>
            <th scope="col">Metric</th>
            {runs.map((run) => (
              <th scope="col" key={run.runId}>
                {run.name}
                {run.isBaseline && " (baseline)"}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {metrics.map((metric) => (
            <tr key={metric.label}>
              <th scope="row">{metric.label}</th>
              {runs.map((run) => (
                <td key={run.runId}>
                  <span className="metric-value">
                    <strong>{metricText(metric, run, reviewed)}</strong>
                    <DeltaChip metric={metric} run={run} reviewed={reviewed} />
                  </span>
                  {run.summary && metric.detail && (
                    <small>{metric.detail(run.summary, run, reviewed)}</small>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function ChangedQuestions({
  runs,
  baseline,
  reviewed,
  cases,
  onOpenCases,
}: {
  runs: LabeledRun[];
  baseline: LabeledRun;
  reviewed: boolean;
  cases: ComparedTestCase[];
  onOpenCases: OpenCases;
}) {
  const changes = runs
    .filter(({ isBaseline }) => !isBaseline)
    .map((run) => {
      const values = cases.map((testCase) => ({
        testCase,
        change: caseChange(testCase, run, baseline, "accuracy", reviewed) ?? 0,
      }));
      return {
        run,
        improved: values.filter(({ change }) => change > 0).length,
        worse: values.filter(({ change }) => change < 0).map(({ testCase }) => testCase),
      };
    });
  const largest = Math.max(
    1,
    ...changes.flatMap(({ improved, worse }) => [improved, worse.length]),
  );
  const worse = cases.filter((testCase) => changes.some((item) => item.worse.includes(testCase)));

  return (
    <section className="panel stack" aria-label="Questions that changed">
      <div className="results-heading">
        <h2>Questions that changed</h2>
        <p>Answer accuracy against {baseline.name}.</p>
      </div>
      {changes.map(({ run, improved, worse }) => (
        <div className="stack tight" key={run.runId}>
          <h3 className="run-name">
            <span className="dot" style={run.style} />
            {run.name}
          </h3>
          {improved + worse.length > 0 && (
            <div className="change-bar" aria-hidden="true">
              <i className="worse" style={{ width: `${(worse.length / largest) * 100}%` }} />
              <i className="better" style={{ width: `${(improved / largest) * 100}%` }} />
            </div>
          )}
          <p className="split-row small">
            <span>{worse.length} got worse</span>
            <span>{improved} improved</span>
          </p>
        </div>
      ))}
      <div>
        {worse.length === 0 ? (
          <p className="muted">No question got worse against this baseline.</p>
        ) : (
          <>
            <h3 className="hint">Got worse in at least one run</h3>
            {worse.slice(0, 3).map((testCase) => (
              <button
                className="changed-question"
                type="button"
                key={testCase.testCaseId}
                onClick={() => onOpenCases("worse", testCase.testCaseId)}
              >
                <span>{testCase.question}</span>
                <span className="danger-text small">
                  {changes
                    .filter((item) => item.worse.includes(testCase))
                    .map(({ run }) => run.shortName)
                    .join(", ")}
                </span>
              </button>
            ))}
          </>
        )}
        <button className="text-button" type="button" onClick={() => onOpenCases("changed")}>
          View all changed questions
        </button>
      </div>
    </section>
  );
}
