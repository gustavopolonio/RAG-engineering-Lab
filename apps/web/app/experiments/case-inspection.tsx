"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { EvaluationDetail } from "../evaluation/types";
import { LoadError } from "../knowledge-base/feedback";
import { useResource } from "../knowledge-base/use-api";
import type { ComparedCaseResult, ComparedRun, ComparedTestCase } from "./types";

type InspectionProps = {
  projectPath: string;
  run: ComparedRun;
  testCase: ComparedTestCase;
  result: ComparedCaseResult;
};

const metricLabels = {
  accuracy: "Answer accuracy",
  recall: "Recall",
  precision: "Precision",
  faithfulness: "Faithfulness",
  safety: "Safety",
} as const;

function scoreIssues(metrics: ComparedCaseResult["metrics"]) {
  if (!metrics) return [];
  const keys = Object.keys(metricLabels) as (keyof typeof metricLabels)[];
  return keys.flatMap((key) => {
    const metric = metrics[key];
    if (metric.status === "scorer_failed") return [{ key, verdict: "Scorer failed" }];
    if (metric.status !== "scored") return [];
    if ("score" in metric && metric.score === 0) return [{ key, verdict: "0%" }];
    if ("violation" in metric && metric.violation) return [{ key, verdict: "Violation" }];
    return [];
  });
}

export function CaseInspection(props: InspectionProps) {
  const [open, setOpen] = useState(false);
  const { result, testCase, run } = props;
  const failed = result.status === "execution_failed" || result.status === "not_run";
  if (!failed && scoreIssues(result.metrics).length === 0) return null;

  return (
    <>
      <button
        type="button"
        className="text-button"
        aria-haspopup="dialog"
        aria-label={`Inspect case ${testCase.position + 1} for ${run.pipelineName} version ${run.version}`}
        onClick={() => setOpen(true)}
      >
        Inspect
      </button>
      {open && <InspectionDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function InspectionDialog({ onClose, ...props }: InspectionProps & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const { run, testCase } = props;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="experiment-inspection"
      aria-labelledby={titleId}
      onCancel={onClose}
    >
      <div className="section-heading">
        <h3 id={titleId}>
          Case {testCase.position + 1} · {run.pipelineName} · Version {run.version}
        </h3>
        <button type="button" className="text-button" onClick={onClose}>
          Close
        </button>
      </div>
      <p className="experiment-inspection-question">{testCase.question}</p>
      <FailureDetails {...props} />
    </dialog>
  );
}

function FailureDetails({ projectPath, run, testCase, result }: InspectionProps) {
  const path = projectPath + "/evaluations/" + encodeURIComponent(run.runId);
  const { resource, refresh } = useResource<EvaluationDetail>(path);
  if (resource?.error) return <LoadError message={resource.error} retry={refresh} />;
  if (!resource?.value) return <p role="status">Loading saved result…</p>;

  const detail = resource.value;
  const saved = detail.cases.find(
    (item) => item.id === result.resultId && item.testCaseId === testCase.testCaseId,
  );
  if (detail.redactedAt || !saved) return <p className="muted">Result details unavailable.</p>;

  if (saved.status === "execution_failed" || saved.status === "not_run") {
    const code = saved.failureCode ?? detail.failureCode;
    return (
      <>
        <div className="notice error">
          <strong>{saved.status === "not_run" ? "Not run" : "Execution failed"}</strong>
          {code && <code>{code}</code>}
        </div>
        {saved.status === "execution_failed" && saved.pipelineRunId && (
          <PipelineStages projectPath={projectPath} run={run} pipelineRunId={saved.pipelineRunId} />
        )}
      </>
    );
  }

  const issues = scoreIssues(saved.metrics);
  if (!saved.metrics || !issues.length) return <p className="muted">No saved failure details.</p>;
  const metrics = saved.metrics;
  return issues.map(({ key, verdict }) => (
    <div className="evaluation-score-row" key={key}>
      <div className="section-heading">
        <strong>{metricLabels[key]}</strong>
        <span className="status failed">{verdict}</span>
      </div>
      {metrics[key].code && <code>{metrics[key].code}</code>}
      <p>{metrics[key].rationale || "No explanation was saved."}</p>
    </div>
  ));
}

const stages = ["retrieval", "context", "generation"] as const;
type StageHistory = Record<(typeof stages)[number], { status: string; reasonCode: string | null }>;

function PipelineStages({
  projectPath,
  run,
  pipelineRunId,
}: {
  projectPath: string;
  run: ComparedRun;
  pipelineRunId: string;
}) {
  const path =
    projectPath +
    "/pipelines/" +
    encodeURIComponent(run.pipelineId) +
    "/versions/" +
    encodeURIComponent(run.pipelineVersionId) +
    "/runs/" +
    encodeURIComponent(pipelineRunId);
  const { resource, refresh } = useResource<StageHistory>(path);
  if (resource?.error) return <LoadError message={resource.error} retry={refresh} />;
  if (!resource?.value) return <p role="status">Loading pipeline stages…</p>;

  const history = resource.value;
  return (
    <ol className="experiment-inspection-stages">
      {stages.map((stage) => {
        const { status, reasonCode } = history[stage];
        return (
          <li key={stage}>
            <strong>{stage}</strong>
            <span className={status === "failed" ? "status failed" : "status"}>{status}</span>
            {status === "failed" && reasonCode && <code>{reasonCode}</code>}
          </li>
        );
      })}
    </ol>
  );
}
