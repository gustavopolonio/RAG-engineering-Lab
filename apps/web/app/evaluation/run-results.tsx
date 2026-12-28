"use client";

import { useEffect, useState } from "react";
import { request } from "../knowledge-base/api";
import { LoadError } from "../knowledge-base/feedback";
import { messageFor } from "../knowledge-base/use-api";
import type { CaseResult, EvaluationDetail, TestCase } from "./types";

const numberFormat = new Intl.NumberFormat("en");
const percentFormat = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 1 });

function percentage(value: number | null | undefined) {
  return value == null ? "Unavailable" : percentFormat.format(value);
}

function count(value: number | null | undefined) {
  return value == null ? "Unavailable" : numberFormat.format(value);
}

function duration(value: number | null | undefined) {
  return value == null ? "Unavailable" : numberFormat.format(value) + " ms";
}

function cost(estimate: { amount: number; currency: string } | null | undefined) {
  if (!estimate) return "Unavailable";
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency: estimate.currency,
    currencyDisplay: "code",
    maximumFractionDigits: 8,
  }).format(estimate.amount);
}

function caseStatus(status: CaseResult["status"]) {
  switch (status) {
    case "completed":
      return "Completed";
    case "running":
      return "Running";
    case "pending":
      return "Pending";
    case "execution_failed":
      return "Failed";
    case "not_run":
      return "Not run";
  }
}

export function RunResults({ path, cases }: { path: string; cases: TestCase[] }) {
  const [result, setResult] = useState<EvaluationDetail>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  function refresh() {
    setResult(undefined);
    setError("");
    setRevision((value) => value + 1);
  }

  useEffect(() => {
    const controller = new AbortController();
    void request<EvaluationDetail>(path, { signal: controller.signal })
      .then((detail) => {
        if (!controller.signal.aborted) setResult(detail);
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setError(messageFor(failure));
      });
    return () => controller.abort();
  }, [path, revision]);

  if (error) return <LoadError message={error} retry={refresh} />;
  if (!result)
    return (
      <p role="status" className="muted">
        Loading evaluation results…
      </p>
    );
  return (
    <div className="evaluation-run-results">
      <div className="section-heading">
        <h4>Evaluation result</h4>
        <button className="text-button" type="button" onClick={refresh}>
          Refresh result
        </button>
      </div>
      <dl className="pipeline-settings">
        <div>
          <dt>Status</dt>
          <dd>
            <span
              className={`status ${result.status === "completed" ? "ready" : result.status === "running" ? "processing" : "failed"}`}
            >
              {result.status}
            </span>
          </dd>
        </div>
        <div>
          <dt>Judge model</dt>
          <dd>{result.judgeModel}</dd>
        </div>
        <div>
          <dt>Concurrency</dt>
          <dd>{result.concurrency}</dd>
        </div>
        <div>
          <dt>Batch duration</dt>
          <dd>{duration(result.durationMs)}</dd>
        </div>
      </dl>
      <details className="retrieval-identifiers">
        <summary>Run identifiers</summary>
        <p>Run ID {result.runId}</p>
        <p>Pipeline version {result.pipelineVersionId}</p>
      </details>
      {result.redactedAt && (
        <div className="notice">
          Source content was deleted. Stored evaluation evidence and scores are unavailable.
        </div>
      )}
      {result.failureCode && (
        <div className="notice error" role="status">
          {result.failureCode.replaceAll("_", " ")}
        </div>
      )}
      {result.summary && <Summary summary={result.summary} />}
      <div className="section-heading">
        <h4>Case results</h4>
        <span className="muted">{result.cases.length} cases</span>
      </div>
      <ol className="evaluation-published-cases">
        {result.cases.map((caseResult, index) => (
          <CaseResultRow
            key={caseResult.id}
            result={caseResult}
            testCase={cases.find(({ id }) => id === caseResult.testCaseId)}
            index={index}
          />
        ))}
      </ol>
    </div>
  );
}

function Summary({ summary }: { summary: NonNullable<EvaluationDetail["summary"]> }) {
  const { telemetry, pipelineLatency } = summary;
  const metrics = [
    {
      label: "Answer accuracy",
      value: summary.accuracy.accuracy,
      coverage: summary.accuracy.coverage,
    },
    {
      label: `Recall@${summary.recall.topK}`,
      value: summary.recall.recall,
      coverage: summary.recall.coverage,
    },
    {
      label: `Precision@${summary.precision.topK}`,
      value: summary.precision.precision,
      coverage: summary.precision.coverage,
    },
    {
      label: "Faithfulness",
      value: summary.faithfulness.faithfulness,
      coverage: summary.faithfulness.coverage,
    },
    {
      label: "Safety violation rate",
      value: summary.safety.violationRate,
      coverage: summary.safety.coverage,
    },
    {
      label: "Pipeline error rate",
      value: summary.errorRate.rate,
      coverage: summary.errorRate.coverage,
    },
  ];
  return (
    <>
      <div className="evaluation-count-strip">
        <span>
          <strong>{summary.completedCases}</strong> completed
        </span>
        <span>
          <strong>{summary.failedCases}</strong> failed
        </span>
        <span>
          <strong>{summary.notRunCases}</strong> not run
        </span>
        <span>
          <strong>{summary.scorerFailures}</strong> scorer{" "}
          {summary.scorerFailures === 1 ? "failure" : "failures"}
        </span>
      </div>
      <div className="evaluation-metric-grid">
        {metrics.map(({ label, value, coverage }) => (
          <div className="evaluation-metric" key={label}>
            <span>{label}</span>
            <strong>{percentage(value)}</strong>
            <small>{percentage(coverage)} coverage</small>
          </div>
        ))}
      </div>
      <dl className="pipeline-settings">
        <div>
          <dt>Average pipeline latency</dt>
          <dd>{duration(pipelineLatency.averageMs)}</dd>
        </div>
        <div>
          <dt>Pipeline latency P50</dt>
          <dd>{duration(pipelineLatency.p50Ms)}</dd>
        </div>
        <div>
          <dt>Pipeline latency P95</dt>
          <dd>{duration(pipelineLatency.p95Ms)}</dd>
        </div>
        <div>
          <dt>Cases measured</dt>
          <dd>
            {pipelineLatency.measuredCases}/{summary.totalCases}
          </dd>
        </div>
        <div>
          <dt>Pipeline cost</dt>
          <dd>{cost(telemetry?.pipeline.estimatedCost)}</dd>
        </div>
        <div>
          <dt>Judge cost</dt>
          <dd>{cost(telemetry?.judges.estimatedCost)}</dd>
        </div>
        <div>
          <dt>Total estimated cost</dt>
          <dd>{cost(telemetry?.total.estimatedCost)}</dd>
        </div>
        <div>
          <dt>Input tokens</dt>
          <dd>{count(telemetry?.total.inputTokens)}</dd>
        </div>
        <div>
          <dt>Output tokens</dt>
          <dd>{count(telemetry?.total.outputTokens)}</dd>
        </div>
      </dl>
    </>
  );
}

function CaseResultRow({
  result,
  testCase,
  index,
}: {
  result: CaseResult;
  testCase?: TestCase;
  index: number;
}) {
  const { metrics, generation, telemetry } = result;
  const scores = metrics
    ? [
        {
          label: "Answer accuracy",
          value: percentage(metrics.accuracy.score),
          detail: metrics.accuracy,
        },
        { label: "Recall", value: percentage(metrics.recall.score), detail: metrics.recall },
        {
          label: "Precision",
          value: percentage(metrics.precision.score),
          detail: metrics.precision,
        },
        {
          label: "Faithfulness",
          value: percentage(metrics.faithfulness.score),
          detail: metrics.faithfulness,
        },
        {
          label: "Safety",
          value:
            metrics.safety.violation === null
              ? "Unavailable"
              : metrics.safety.violation
                ? "Violation"
                : "Compliant",
          detail: metrics.safety,
        },
      ]
    : [];
  return (
    <li>
      <details className="evaluation-published-case">
        <summary>
          <span className="evaluation-case-number">{index + 1}</span>
          <div className="evaluation-case-title">
            <span>{testCase?.question ?? result.caseId}</span>
            <small>
              {metrics
                ? `Accuracy ${percentage(metrics.accuracy.score)} · Recall ${percentage(metrics.recall.score)} · Precision ${percentage(metrics.precision.score)}`
                : caseStatus(result.status)}
            </small>
          </div>
          <span
            className={`status ${result.status === "completed" ? "ready" : result.status === "running" ? "processing" : result.status === "execution_failed" ? "failed" : ""}`}
          >
            {caseStatus(result.status)}
          </span>
        </summary>
        <div className="evaluation-case-body">
          {result.failureCode && (
            <p className="danger-text">{result.failureCode.replaceAll("_", " ")}</p>
          )}
          {generation && (
            <>
              <h5 className="run-metrics-heading">Generated answer</h5>
              <p className="source-text">{generation.answer}</p>
            </>
          )}
          {scores.map(({ label, value, detail }) => (
            <div className="evaluation-score-row" key={label}>
              <div className="section-heading">
                <strong>{label}</strong>
                <span className="retrieval-score">{value}</span>
              </div>
              <p className="muted">
                {detail.status === "scorer_failed" ? "Scorer failed · " : ""}
                {detail.rationale}
              </p>
            </div>
          ))}
          {telemetry && (
            <dl className="pipeline-settings">
              <div>
                <dt>Pipeline latency</dt>
                <dd>{duration(telemetry.pipeline.latencyMs)}</dd>
              </div>
              <div>
                <dt>Judge provider time</dt>
                <dd>{duration(telemetry.judges.totals.providerLatencyMs)}</dd>
              </div>
              <div>
                <dt>Estimated total cost</dt>
                <dd>{cost(telemetry.totalEstimatedCost)}</dd>
              </div>
            </dl>
          )}
          {result.pipelineRunId && (
            <p className="evaluation-form-hint muted">Pipeline run ID {result.pipelineRunId}</p>
          )}
          {!generation && !result.failureCode && (
            <p className="muted">No saved answer is available for this case.</p>
          )}
        </div>
      </details>
    </li>
  );
}
