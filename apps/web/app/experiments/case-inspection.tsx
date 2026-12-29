"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { CaseResult, EvaluationDetail } from "../evaluation/types";
import { LoadError } from "../knowledge-base/feedback";
import { useResource } from "../knowledge-base/use-api";
import { RunAnswer, RunContext, type SavedRunDetails } from "../pipelines/run-details";
import { RankedMatches } from "../retrieval/ranked-matches";
import { ReviewEditor } from "./review-editor";
import type { ComparedCaseResult, ComparedRun, ComparedTestCase } from "./types";

type InspectionProps = {
  onReviewed: () => void;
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

export function CaseInspection(props: InspectionProps) {
  const [open, setOpen] = useState(false);
  const { result, testCase, run } = props;
  if (result.status === "pending" || result.status === "running") return null;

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
      <CaseDetails {...props} />
    </dialog>
  );
}

function CaseDetails({ projectPath, run, testCase, result, onReviewed }: InspectionProps) {
  const path = projectPath + "/evaluations/" + encodeURIComponent(run.runId);
  const { resource, refresh } = useResource<EvaluationDetail>(path);
  if (resource?.error) return <LoadError message={resource.error} retry={refresh} />;
  if (!resource?.value) return <p role="status">Loading saved result…</p>;

  const detail = resource.value;
  const saved = detail.cases.find(
    (item) => item.id === result.resultId && item.testCaseId === testCase.testCaseId,
  );
  if (detail.redactedAt || !saved) return <p className="muted">Result details unavailable.</p>;

  const failed = saved.status === "execution_failed" || saved.status === "not_run";
  const code = saved.failureCode ?? detail.failureCode;
  return (
    <>
      {failed && (
        <div className="notice error">
          <strong>{saved.status === "not_run" ? "Not run" : "Execution failed"}</strong>
          {code && <code>{code}</code>}
        </div>
      )}
      {saved.metrics && (
        <CaseJudgments
          metrics={saved.metrics}
          reviews={saved.reviews}
          path={path + "/results/" + encodeURIComponent(saved.id) + "/reviews"}
          onReviewed={onReviewed}
        />
      )}
      {saved.pipelineRunId && saved.status !== "not_run" && (
        <CaseEvidence
          projectPath={projectPath}
          run={run}
          pipelineRunId={saved.pipelineRunId}
          saved={saved}
        />
      )}
      {!saved.pipelineRunId && saved.status === "completed" && (
        <p className="muted">Pipeline details unavailable.</p>
      )}
    </>
  );
}

function CaseJudgments({
  metrics,
  reviews,
  path,
  onReviewed,
}: {
  metrics: NonNullable<CaseResult["metrics"]>;
  reviews: CaseResult["reviews"];
  path: string;
  onReviewed: () => void;
}) {
  const keys = Object.keys(metricLabels) as (keyof typeof metricLabels)[];
  return keys.map((key) => {
    const metric = metrics[key];
    const reviewable =
      metric.status === "scored" &&
      metric.method === "llm_judge" &&
      (key === "accuracy" || key === "faithfulness" || key === "safety");
    const failed = "score" in metric ? metric.score === 0 : metric.violation === true;
    if (!reviewable && !failed && metric.status !== "scorer_failed") return null;
    const verdict =
      metric.status === "scorer_failed"
        ? "Scorer failed"
        : key === "safety"
          ? failed
            ? "Violation"
            : "No violation"
          : failed
            ? "0%"
            : "100%";
    return (
      <div className="evaluation-score-row" key={key}>
        <div className="section-heading">
          <strong>
            {metricLabels[key]} {reviewable && "· LLM judge"}
          </strong>
          <span
            className={
              failed || metric.status === "scorer_failed" ? "status failed" : "status ready"
            }
          >
            {verdict}
          </span>
        </div>
        {metric.code && <code>{metric.code}</code>}
        <p>{metric.rationale || "No explanation was saved."}</p>
        {key === "faithfulness" && !!metrics.faithfulness.evidence?.length && (
          <small className="muted">
            Judge evidence{" "}
            {metrics.faithfulness.evidence.map(({ sourceId }) => sourceId).join(", ")}
          </small>
        )}
        {reviewable && (
          <ReviewEditor path={path} metric={key} review={reviews[key]} onReviewed={onReviewed} />
        )}
      </div>
    );
  });
}

function CaseEvidence({
  projectPath,
  run,
  pipelineRunId,
  saved,
}: {
  projectPath: string;
  run: ComparedRun;
  pipelineRunId: string;
  saved: CaseResult;
}) {
  const path =
    projectPath +
    "/pipelines/" +
    encodeURIComponent(run.pipelineId) +
    "/versions/" +
    encodeURIComponent(run.pipelineVersionId) +
    "/runs/" +
    encodeURIComponent(pipelineRunId);
  const { resource, refresh } = useResource<SavedRunDetails>(path);
  if (resource?.error) return <LoadError message={resource.error} retry={refresh} />;
  if (!resource?.value) return <p role="status">Loading pipeline details…</p>;

  const history = resource.value;
  const { generation, context, retrieval } = history;
  if (retrieval.reasonCode === "INDEX_VERSION_UNAVAILABLE") {
    return <p className="muted">Evidence unavailable because a source was deleted.</p>;
  }
  const skipped = generation.status === "skipped" && generation.reasonCode === "EMPTY_CONTEXT";
  const answer = skipped ? { ...generation, result: saved.generation } : generation;
  return (
    <div className="experiment-evidence">
      {saved.status === "execution_failed" && <PipelineStages history={history} />}
      {saved.status === "completed" && (
        <RunAnswer generation={answer} sources={context.sources} runId={pipelineRunId} />
      )}
      {context.status === "completed" && (
        <RunContext sources={context.sources} runId={pipelineRunId} />
      )}
      {retrieval.status === "completed" && (
        <section className="retrieval-card retrieval-results">
          {retrieval.matches === null ? (
            <p className="muted">Saved retrieval results are unavailable.</p>
          ) : retrieval.matches.length === 0 ? (
            <p className="muted">No chunks matched this run.</p>
          ) : (
            <details>
              <summary>Retrieved chunks ({retrieval.matches.length})</summary>
              <RankedMatches matches={retrieval.matches} />
            </details>
          )}
        </section>
      )}
    </div>
  );
}

const stages = ["retrieval", "context", "generation"] as const;

function PipelineStages({ history }: { history: SavedRunDetails }) {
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
