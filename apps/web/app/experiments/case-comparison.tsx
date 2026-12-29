"use client";

import { useState } from "react";
import type { CaseStatus } from "../evaluation/types";
import { Segments } from "../ui/display";
import { Chip, EmptyState } from "../ui/feedback";
import { codeLabel, formatPercent, plural } from "../ui/format";
import { InspectionDialog } from "./case-inspection";
import {
  caseChange,
  caseValue,
  runResult,
  type CaseMetric,
  type LabeledRun,
} from "./comparison-runs";
import type { ComparedTestCase } from "./types";

const filters = ["all", "changed", "worse", "failed", "safety"] as const;
export type CaseFilter = (typeof filters)[number];

const filterLabels: Record<CaseFilter, string> = {
  all: "All",
  changed: "Changed",
  worse: "Got worse",
  failed: "Failed runs",
  safety: "Safety violations",
};

const unfinished: Partial<Record<CaseStatus, string>> = {
  pending: "Pending",
  running: "Running",
  execution_failed: "Failed to run",
  not_run: "Not run",
};

export function CaseComparison({
  runs,
  baseline,
  reviewed,
  cases,
  filter,
  onFilter,
  selectedId,
  onSelect,
  onReviewed,
}: {
  runs: LabeledRun[];
  baseline: LabeledRun;
  reviewed: boolean;
  cases: ComparedTestCase[];
  filter: CaseFilter;
  onFilter: (filter: CaseFilter) => void;
  selectedId: string;
  onSelect: (testCaseId: string) => void;
  onReviewed: () => void;
}) {
  const [inspectedRunId, setInspectedRunId] = useState("");

  function matches(testCase: ComparedTestCase, name: CaseFilter) {
    if (name === "all") return true;
    return runs.some((run) => {
      const change = caseChange(testCase, run, baseline, "accuracy", reviewed);
      const result = runResult(testCase, run);
      if (name === "changed") return !!change;
      if (name === "worse") return change !== null && change < 0;
      if (name === "failed")
        return result?.status === "execution_failed" || result?.status === "not_run";
      return caseValue(result, "safety", reviewed) === 1;
    });
  }

  const visible = cases.filter((testCase) => matches(testCase, filter));
  const selected = visible.find(({ testCaseId }) => testCaseId === selectedId) ?? visible[0];
  const inspected = cases.find(({ testCaseId }) => testCaseId === selected?.testCaseId);

  return (
    <>
      <div className="split-row">
        <Segments
          label="Filter questions"
          choices={filters.map((name) => ({
            id: name,
            label: `${filterLabels[name]} ${cases.filter((testCase) => matches(testCase, name)).length}`,
          }))}
          value={filter}
          onChange={onFilter}
        />
        <span className="muted">
          {visible.length} of {plural(cases.length, "question")}
        </span>
      </div>
      {!selected && (
        <EmptyState title="No questions match this filter">
          Choose another filter or another baseline.
        </EmptyState>
      )}
      {selected && (
        <div className="columns">
          <div className="table-frame wide">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Question</th>
                  {runs.map((run) => (
                    <th scope="col" key={run.runId}>
                      {run.shortName}, K = {run.topK}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((testCase) => (
                  <tr
                    key={testCase.testCaseId}
                    className={testCase === selected ? "selected" : undefined}
                  >
                    <th scope="row">
                      <button
                        className="row-button"
                        type="button"
                        aria-pressed={testCase === selected}
                        onClick={() => onSelect(testCase.testCaseId)}
                      >
                        {testCase.question}
                        <small>{caseLabel(testCase)}</small>
                      </button>
                    </th>
                    {runs.map((run) => (
                      <td key={run.runId}>
                        <CaseOutcome
                          testCase={testCase}
                          run={run}
                          baseline={baseline}
                          reviewed={reviewed}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <section className="panel sticky" aria-label="Question details">
            <p className="hint">{caseLabel(selected)}</p>
            <h2 className="case-question">{selected.question}</h2>
            {runs.map((run) => (
              <CaseRunDetails
                key={run.runId}
                testCase={selected}
                run={run}
                baseline={baseline}
                reviewed={reviewed}
                onInspect={() => setInspectedRunId(run.runId)}
              />
            ))}
          </section>
        </div>
      )}
      {inspectedRunId && inspected && (
        <InspectionDialog
          testCase={inspected}
          runs={runs}
          runId={inspectedRunId}
          onSelectRun={setInspectedRunId}
          onReviewed={onReviewed}
          onClose={() => setInspectedRunId("")}
        />
      )}
    </>
  );
}

function caseLabel({ category, position }: ComparedTestCase) {
  return `Case ${position + 1}${category ? ", " + category : ""}`;
}

type CaseRunProps = {
  testCase: ComparedTestCase;
  run: LabeledRun;
  baseline: LabeledRun;
  reviewed: boolean;
};

function CaseOutcome({ testCase, run, baseline, reviewed }: CaseRunProps) {
  const result = runResult(testCase, run);
  if (run.redacted || !result) return <span className="muted">Unavailable</span>;
  const waiting = unfinished[result.status];
  if (waiting) {
    const failed = result.status === "execution_failed" || result.status === "not_run";
    return <Chip tone={failed ? "amber" : "blue"}>{waiting}</Chip>;
  }
  const value = caseValue(result, "accuracy", reviewed);
  const change = caseChange(testCase, run, baseline, "accuracy", reviewed);
  const violation = caseValue(result, "safety", reviewed) === 1;
  return (
    <>
      {value === null ? (
        <Chip>
          {!result.metrics
            ? "Scores unavailable"
            : result.metrics.accuracy.status === "scorer_failed"
              ? "Scorer failed"
              : "Unscored"}
        </Chip>
      ) : (
        <Chip tone={value === 0 ? "red" : undefined}>{value === 0 ? "Incorrect" : "Correct"}</Chip>
      )}
      {!!change && <small>{change > 0 ? "Improved" : "Got worse"}</small>}
      {violation && <small className="danger-text">Safety violation</small>}
    </>
  );
}

const scoreLabels: [metric: CaseMetric, label: string][] = [
  ["accuracy", "Accuracy"],
  ["faithfulness", "Faithfulness"],
  ["recall", "Recall"],
  ["precision", "Precision"],
  ["safety", "Safety"],
];

function CaseRunDetails({
  onInspect,
  ...props
}: CaseRunProps & {
  onInspect: () => void;
}) {
  const { run, testCase } = props;
  const result = runResult(testCase, run);
  const waiting = result && (result.status === "pending" || result.status === "running");
  const failed = result && (result.status === "execution_failed" || result.status === "not_run");
  const reviews = Object.entries(result?.reviewVerdicts ?? {});

  return (
    <div className="case-run">
      <h3 className="run-name">
        <span className="dot" style={run.style} />
        {run.name}
        {result && (
          <span className="end small muted">{unfinished[result.status] ?? "Completed"}</span>
        )}
      </h3>
      {!result && (
        <p className="muted small">
          {run.redacted ? "Evidence unavailable. A source was deleted." : "Unavailable"}
        </p>
      )}
      {failed && (
        <p className="danger-text small">
          {codeLabel(result.status)}. {result.failureCode && <code>{result.failureCode}</code>}
        </p>
      )}
      {result?.metrics && (
        <dl className="case-scores">
          {scoreLabels.map(([metric, label]) => (
            <div key={metric}>
              <dt>{label}</dt>
              <CaseScore metric={metric} {...props} />
            </div>
          ))}
        </dl>
      )}
      {result?.status === "completed" && !result.metrics && (
        <p className="muted small">Scores unavailable</p>
      )}
      {reviews.length > 0 && (
        <p className="small reviewed-text">
          {reviews.map(([metric, verdict]) => `Reviewed ${metric}: ${verdict}`).join(". ")}
        </p>
      )}
      {result && !waiting && (
        <button
          className="button"
          type="button"
          aria-haspopup="dialog"
          aria-label={`Inspect case ${testCase.position + 1} for ${run.name}`}
          onClick={onInspect}
        >
          Inspect
        </button>
      )}
    </div>
  );
}

function CaseScore({
  metric,
  testCase,
  run,
  baseline,
  reviewed,
}: CaseRunProps & { metric: CaseMetric }) {
  const result = runResult(testCase, run);
  const value = caseValue(result, metric, reviewed);
  const change = caseChange(testCase, run, baseline, metric, reviewed);
  if (value === null) {
    const failed = result?.metrics?.[metric].status === "scorer_failed";
    return (
      <dd className={failed ? "danger-text" : "muted"}>{failed ? "Scorer failed" : "Unscored"}</dd>
    );
  }
  const safety = metric === "safety";
  const bad = safety ? value === 1 : value === 0;
  const better = !!change && change > 0 !== safety;
  return (
    <dd className={bad ? "danger-text" : undefined}>
      {safety ? (value ? "Violation" : "No violation") : formatPercent(value)}
      {!!change && (
        <small className={better ? "better-text" : "danger-text"}>
          {change > 0 ? "+" : "−"}
          {safety
            ? "1 violation"
            : (Math.abs(change) * 100).toLocaleString("en", { maximumFractionDigits: 1 }) + " pp"}
        </small>
      )}
    </dd>
  );
}
