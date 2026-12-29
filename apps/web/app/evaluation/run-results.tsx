"use client";

import { useState, type ReactNode } from "react";
import { useResource } from "../knowledge-base/use-api";
import { Dialog } from "../ui/dialog";
import { Facts, Identifiers, PanelHeading, Segments } from "../ui/display";
import { Busy, Chip, LoadError } from "../ui/feedback";
import {
  codeLabel,
  formatCost,
  formatCount,
  formatLatency,
  formatPercent,
  modelLabel,
} from "../ui/format";
import { MetricTiles } from "../ui/metric-tiles";
import { SafetyChip, ScoreChip } from "./score-chips";
import type { CaseResult, EvaluationDetail, TestCase } from "./types";

const caseStatuses: Record<CaseResult["status"], string> = {
  completed: "completed",
  running: "running",
  pending: "pending",
  execution_failed: "execution failed",
  not_run: "not run",
};

export function RunResults({
  path,
  name,
  cases,
  actions,
}: {
  path: string;
  name: string;
  cases: TestCase[];
  actions: ReactNode;
}) {
  const { resource, refresh } = useResource<EvaluationDetail>(path);
  const result = resource?.value;

  return (
    <>
      <section className="panel" aria-label="Evaluation result">
        <PanelHeading
          title="Evaluation result"
          aside={<div className="button-row">{actions}</div>}
        />
        <div className="stack">
          {!resource && <Busy>Loading evaluation results…</Busy>}
          {resource?.error !== undefined && <LoadError message={resource.error} retry={refresh} />}
          {result && <ResultSummary result={result} />}
        </div>
      </section>
      {result && !result.redactedAt && result.cases.length > 0 && (
        <CaseResults name={name} results={result.cases} cases={cases} />
      )}
    </>
  );
}

function ResultSummary({ result }: { result: EvaluationDetail }) {
  const { summary } = result;
  return (
    <>
      <div className="split-row muted">
        <span className="button-row">
          <Chip
            tone={
              result.status === "completed" ? "green" : result.status === "running" ? "blue" : "red"
            }
          >
            {codeLabel(result.status)}
          </Chip>
          {summary && (
            <span>
              {summary.completedCases} completed, {summary.failedCases} failed,{" "}
              {summary.notRunCases} not run, {summary.scorerFailures} scorer{" "}
              {summary.scorerFailures === 1 ? "failure" : "failures"}
            </span>
          )}
        </span>
        <span>
          Judged by {modelLabel(result.judgeModel)}, {result.concurrency} at a time
          {result.durationMs !== null && `, in ${formatLatency(result.durationMs)}`}
        </span>
      </div>
      {result.redactedAt && (
        <p className="notice amber">
          Source content was deleted. Stored evaluation evidence and scores are unavailable.
        </p>
      )}
      {result.failureCode && (
        <div className="notice red" role="status">
          <span>The batch stopped before it finished.</span>
          <code>{result.failureCode}</code>
        </div>
      )}
      {summary && <Summary summary={summary} />}
      <Identifiers
        items={[
          ["Run", result.runId],
          ["Pipeline version", result.pipelineVersionId],
        ]}
      />
    </>
  );
}

function Summary({ summary }: { summary: NonNullable<EvaluationDetail["summary"]> }) {
  const { telemetry, pipelineLatency } = summary;
  const metrics: [label: string, value: number | null, coverage: number | null][] = [
    ["Answer accuracy", summary.accuracy.accuracy, summary.accuracy.coverage],
    [`Recall@${summary.recall.topK}`, summary.recall.recall, summary.recall.coverage],
    [
      `Precision@${summary.precision.topK}`,
      summary.precision.precision,
      summary.precision.coverage,
    ],
    ["Faithfulness", summary.faithfulness.faithfulness, summary.faithfulness.coverage],
    ["Safety violation rate", summary.safety.violationRate, summary.safety.coverage],
    ["Pipeline error rate", summary.errorRate.rate, summary.errorRate.coverage],
  ];
  return (
    <>
      <MetricTiles
        items={metrics.map(([label, value, coverage]) => ({
          label,
          value: formatPercent(value),
          detail: formatPercent(coverage) + " coverage",
        }))}
      />
      <details className="more" open>
        <summary>Latency, cost and tokens</summary>
        <Facts
          layout="triple"
          items={[
            ["Average latency", formatLatency(pipelineLatency.averageMs)],
            ["Latency P50", formatLatency(pipelineLatency.p50Ms)],
            ["Latency P95", formatLatency(pipelineLatency.p95Ms)],
            ["Cases measured", `${pipelineLatency.measuredCases} of ${summary.totalCases}`],
            ["Pipeline cost", formatCost(telemetry?.pipeline.estimatedCost)],
            ["Judge cost", formatCost(telemetry?.judges.estimatedCost)],
            ["Total estimated cost", formatCost(telemetry?.total.estimatedCost)],
            ["Input tokens", formatCount(telemetry?.total.inputTokens)],
            ["Output tokens", formatCount(telemetry?.total.outputTokens)],
          ]}
        />
      </details>
    </>
  );
}

function needsLook({ metrics, status }: CaseResult) {
  if (status === "execution_failed" || status === "not_run") return true;
  if (!metrics) return false;
  return (
    metrics.accuracy.score === 0 ||
    metrics.faithfulness.score === 0 ||
    metrics.safety.violation === true ||
    Object.values(metrics).some((metric) => metric.status === "scorer_failed")
  );
}

type CaseEntry = { result: CaseResult; question: string; position: number };

function CaseResults({
  name,
  results,
  cases,
}: {
  name: string;
  results: CaseResult[];
  cases: TestCase[];
}) {
  const entries: CaseEntry[] = results.map((result, index) => ({
    result,
    question: cases.find(({ id }) => id === result.testCaseId)?.question ?? result.caseId,
    position: index + 1,
  }));
  const flagged = entries.filter(({ result }) => needsLook(result));
  const [filter, setFilter] = useState<"flagged" | "all">(flagged.length ? "flagged" : "all");
  const [open, setOpen] = useState<CaseEntry>();
  const visible = filter === "flagged" ? flagged : entries;

  return (
    <>
      <Segments
        label="Filter results"
        choices={[
          { id: "flagged", label: `Needs a look ${flagged.length}` },
          { id: "all", label: `All ${entries.length}` },
        ]}
        value={filter}
        onChange={setFilter}
      />
      {visible.length === 0 ? (
        <p className="notice green">No case failed, scored 0% or broke a safety constraint.</p>
      ) : (
        <div className="table-frame">
          <table className="data-table roomy">
            <thead>
              <tr>
                <th scope="col">Question</th>
                <th scope="col">Accuracy</th>
                <th scope="col">Recall</th>
                <th scope="col">Precision</th>
                <th scope="col">Faithfulness</th>
                <th scope="col">Safety</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((entry) => {
                const { metrics, status } = entry.result;
                return (
                  <tr key={entry.result.id}>
                    <th scope="row">
                      <button
                        className="row-button"
                        type="button"
                        aria-haspopup="dialog"
                        onClick={() => setOpen(entry)}
                      >
                        <span className="text-link">{entry.question}</span>
                        <small>
                          Case {entry.position}, {caseStatuses[status]}
                        </small>
                      </button>
                    </th>
                    {metrics ? (
                      <>
                        <td>
                          <ScoreChip metric={metrics.accuracy} />
                        </td>
                        <td>
                          <ScoreChip metric={metrics.recall} />
                        </td>
                        <td>
                          <ScoreChip metric={metrics.precision} />
                        </td>
                        <td>
                          <ScoreChip metric={metrics.faithfulness} />
                        </td>
                        <td>
                          <SafetyChip metric={metrics.safety} />
                        </td>
                      </>
                    ) : (
                      <td colSpan={5} className="muted">
                        No scores
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {open && <CaseResultDialog name={name} entry={open} onClose={() => setOpen(undefined)} />}
    </>
  );
}

function CaseResultDialog({
  name,
  entry: { position, question, result },
  onClose,
}: {
  name: string;
  entry: CaseEntry;
  onClose: () => void;
}) {
  const { failureCode, generation, metrics, pipelineRunId, status, telemetry } = result;
  return (
    <Dialog
      title={`Case ${position}, ${name}`}
      size="large"
      onClose={onClose}
      footer={
        <button className="button" type="button" onClick={onClose}>
          Close
        </button>
      }
    >
      <div className="stack">
        <p className="dialog-question">{question}</p>
        {status !== "completed" && (
          <div className={status === "execution_failed" ? "notice red" : "notice amber"}>
            <strong>{codeLabel(status)}</strong>
            {failureCode && <code>{failureCode}</code>}
          </div>
        )}
        {generation ? (
          <div className="inset">
            <h3 className="hint">Generated answer</h3>
            <p className="pre-line">{generation.answer}</p>
          </div>
        ) : (
          <p className="muted">No saved answer is available for this case.</p>
        )}
        {metrics && (
          <div>
            {(
              [
                ["Answer accuracy", metrics.accuracy],
                ["Recall", metrics.recall],
                ["Precision", metrics.precision],
                ["Faithfulness", metrics.faithfulness],
                ["Safety", metrics.safety],
              ] as const
            ).map(([label, metric]) => (
              <div className="score-row" key={label}>
                <div className="split-row">
                  <strong>{label}</strong>
                  {"violation" in metric ? (
                    <SafetyChip metric={metric} />
                  ) : (
                    <ScoreChip metric={metric} />
                  )}
                </div>
                {metric.code && <code className="danger-text">{metric.code}</code>}
                <p className="muted">{metric.rationale || "No explanation was saved."}</p>
              </div>
            ))}
          </div>
        )}
        <Facts
          items={[
            ...(telemetry
              ? ([
                  ["Pipeline latency", formatLatency(telemetry.pipeline.latencyMs)],
                  ["Judge time", formatLatency(telemetry.judges.totals.providerLatencyMs)],
                  ["Estimated total cost", formatCost(telemetry.totalEstimatedCost)],
                ] as [string, ReactNode][])
              : []),
            ...(pipelineRunId
              ? ([["Pipeline run ID", pipelineRunId]] as [string, ReactNode][])
              : []),
          ]}
        />
      </div>
    </Dialog>
  );
}
