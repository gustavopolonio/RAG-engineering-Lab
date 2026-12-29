"use client";

import { useEffect, useState } from "react";
import { SafetyChip, ScoreChip } from "../evaluation/score-chips";
import type { CaseResult, EvaluationDetail } from "../evaluation/types";
import { useResource } from "../knowledge-base/use-api";
import {
  indexUnavailable,
  isEmptyContext,
  isInsufficient,
  RunAnswer,
  RunContext,
  showContextSource,
  type SavedRunDetails,
} from "../pipelines/run-evidence";
import { RankedMatches } from "../retrieval/ranked-matches";
import { useProject } from "../shell/project-context";
import { Dialog } from "../ui/dialog";
import { Facts, Identifiers, Segments } from "../ui/display";
import { Busy, Chip, LoadError } from "../ui/feedback";
import { codeLabel, formatCost, formatCount, formatLatency } from "../ui/format";
import type { LabeledRun } from "./comparison-runs";
import { ReviewEditor } from "./review-editor";
import type { ComparedTestCase } from "./types";

export function InspectionDialog({
  testCase,
  runs,
  runId,
  onSelectRun,
  onReviewed,
  onClose,
}: {
  testCase: ComparedTestCase;
  runs: LabeledRun[];
  runId: string;
  onSelectRun: (runId: string) => void;
  onReviewed: () => void;
  onClose: () => void;
}) {
  const run = runs.find((item) => item.runId === runId) ?? runs[0];
  return (
    <Dialog
      title={`Case ${testCase.position + 1}, ${run.pipelineName}, version ${run.version}`}
      size="extra-large"
      onClose={onClose}
      footer={
        <button className="button" type="button" onClick={onClose}>
          Close
        </button>
      }
    >
      <div className="stack">
        <p className="dialog-question">{testCase.question}</p>
        {runs.length > 1 && (
          <div className="button-row">
            <span className="muted">Run</span>
            <Segments
              label="Pipeline run"
              choices={runs.map((item) => ({ id: item.runId, label: item.name }))}
              value={run.runId}
              onChange={onSelectRun}
            />
          </div>
        )}
        <CaseInspection key={run.runId} testCase={testCase} run={run} onReviewed={onReviewed} />
      </div>
    </Dialog>
  );
}

function CaseInspection({
  testCase,
  run,
  onReviewed,
}: {
  testCase: ComparedTestCase;
  run: LabeledRun;
  onReviewed: () => void;
}) {
  const { apiPath } = useProject();
  const result = testCase.results[run.runId];
  const path = apiPath + "/evaluations/" + encodeURIComponent(run.runId);
  const { resource, refresh } = useResource<EvaluationDetail>(path);
  const [latest, setLatest] = useState<EvaluationDetail>();
  // A saved review reloads the result. Keep the current one on screen until it arrives.
  if (resource?.value && resource.value !== latest) setLatest(resource.value);
  const detail = resource?.value ?? latest;

  if (resource?.error !== undefined) return <LoadError message={resource.error} retry={refresh} />;
  if (!detail) return <Busy>Loading saved result…</Busy>;

  const saved = detail.cases.find(
    (item) => item.id === result?.resultId && item.testCaseId === testCase.testCaseId,
  );
  if (detail.redactedAt || !saved) {
    return <p className="notice amber">Result details unavailable.</p>;
  }
  if (saved.status === "pending" || saved.status === "running") {
    return <p className="notice blue">This case has not finished yet.</p>;
  }

  const code = saved.failureCode ?? detail.failureCode;
  return (
    <>
      {saved.status !== "completed" && (
        <div className="notice red">
          <strong>{codeLabel(saved.status)}</strong>
          {code && <code>{code}</code>}
        </div>
      )}
      <div className="columns inspection">
        {saved.metrics && (
          <section aria-label="Scores">
            <h3>Scores</h3>
            <CaseJudgments
              metrics={saved.metrics}
              reviews={saved.reviews}
              path={path + "/results/" + encodeURIComponent(saved.id) + "/reviews"}
              onReviewed={() => {
                refresh();
                onReviewed();
              }}
            />
          </section>
        )}
        {saved.pipelineRunId && saved.status !== "not_run" && (
          <CaseEvidence run={run} pipelineRunId={saved.pipelineRunId} saved={saved} />
        )}
        {!saved.pipelineRunId && saved.status === "completed" && (
          <p className="notice">Pipeline details unavailable.</p>
        )}
      </div>
    </>
  );
}

const judgments = [
  ["accuracy", "Answer accuracy"],
  ["faithfulness", "Faithfulness"],
  ["safety", "Safety"],
  ["recall", "Recall"],
  ["precision", "Precision"],
] as const;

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
  return judgments.map(([key, label]) => {
    const metric = metrics[key];
    const evidence = key === "faithfulness" ? metrics.faithfulness.evidence : undefined;
    return (
      <div className="score-row" key={key}>
        <div className="split-row">
          <span>
            <strong>{label}</strong>{" "}
            {metric.method && (
              <span className="muted small">
                {metric.method === "llm_judge" ? "LLM judge" : "Checked by rule"}
              </span>
            )}
          </span>
          {key === "safety" ? (
            <SafetyChip metric={metrics.safety} />
          ) : (
            <ScoreChip metric={metrics[key]} />
          )}
        </div>
        {metric.code && <code className="danger-text">{metric.code}</code>}
        <p>{metric.rationale || "No explanation was saved."}</p>
        {!!evidence?.length && (
          <p className="hint">
            Judge evidence: {evidence.map(({ sourceId }) => sourceId).join(", ")}
          </p>
        )}
        {metric.status === "scored" &&
          metric.method === "llm_judge" &&
          (key === "accuracy" || key === "faithfulness" || key === "safety") && (
            <ReviewEditor path={path} metric={key} review={reviews[key]} onReviewed={onReviewed} />
          )}
      </div>
    );
  });
}

function CaseEvidence({
  run,
  pipelineRunId,
  saved,
}: {
  run: LabeledRun;
  pipelineRunId: string;
  saved: CaseResult;
}) {
  const { apiPath } = useProject();
  const { resource, refresh } = useResource<SavedRunDetails>(
    `${apiPath}/pipelines/${encodeURIComponent(run.pipelineId)}/versions/${encodeURIComponent(run.pipelineVersionId)}/runs/${encodeURIComponent(pipelineRunId)}`,
  );
  const [cited, setCited] = useState<{ sourceId: string }>();

  useEffect(() => {
    if (cited) showContextSource(pipelineRunId, cited.sourceId);
  }, [cited, pipelineRunId]);

  if (resource?.error !== undefined) return <LoadError message={resource.error} retry={refresh} />;
  if (!resource) return <Busy>Loading pipeline details…</Busy>;

  const { context, generation, retrieval } = resource.value;
  if (retrieval.reasonCode === indexUnavailable) {
    return <p className="notice amber">Evidence unavailable because a source was deleted.</p>;
  }
  const answer = isEmptyContext(generation)
    ? { ...generation, result: saved.generation }
    : generation;
  const usage = saved.telemetry?.pipeline;

  return (
    <section className="evidence stack" aria-label="Answer and evidence">
      {saved.status === "execution_failed" && <PipelineStages details={resource.value} />}
      {saved.status === "completed" && (
        <>
          <h3>{isInsufficient(answer) ? "Insufficient evidence" : "Saved answer"}</h3>
          <RunAnswer
            generation={answer}
            sources={context.sources}
            onCite={(sourceId) => setCited({ sourceId })}
          />
          {usage && (
            <Facts
              items={[
                ["Latency", formatLatency(usage.latencyMs)],
                ["Estimated cost", formatCost(usage.totals.estimatedCost)],
                ["Input tokens", formatCount(usage.totals.inputTokens)],
                ["Output tokens", formatCount(usage.totals.outputTokens)],
              ]}
            />
          )}
        </>
      )}
      {context.status === "completed" && (
        <>
          <h3>Sent to the model</h3>
          <RunContext
            sources={context.sources}
            citations={answer.result?.citations}
            selectedId={cited?.sourceId}
            runId={pipelineRunId}
          />
        </>
      )}
      {retrieval.status === "completed" &&
        (retrieval.matches === null ? (
          <p className="muted">Saved retrieval results are unavailable.</p>
        ) : retrieval.matches.length === 0 ? (
          <p className="muted">No chunks matched this run.</p>
        ) : (
          <details className="more">
            <summary>Retrieved chunks ({retrieval.matches.length})</summary>
            <RankedMatches matches={retrieval.matches} />
          </details>
        ))}
      <Identifiers items={[["Pipeline run", pipelineRunId]]} />
    </section>
  );
}

function PipelineStages({ details }: { details: SavedRunDetails }) {
  return (
    <div>
      <h3>Pipeline stages</h3>
      <ol className="stages">
        {(["retrieval", "context", "generation"] as const).map((stage) => {
          const { status, reasonCode } = details[stage];
          return (
            <li key={stage}>
              <span>{codeLabel(stage)}</span>
              <Chip
                tone={status === "failed" ? "red" : status === "completed" ? "green" : undefined}
              >
                {codeLabel(status)}
              </Chip>
              {status === "failed" && reasonCode && <code>{reasonCode}</code>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
