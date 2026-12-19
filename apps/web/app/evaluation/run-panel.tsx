"use client";

import { useState, type FormEvent } from "react";
import { ApiRequestError, jsonRequest, request } from "../knowledge-base/api";
import { LoadError } from "../knowledge-base/feedback";
import { useAction, useCollection } from "../knowledge-base/use-api";
import type { Pipeline, PipelineVersion } from "../pipelines/types";
import { RunResults } from "./run-results";
import type {
  DatasetVersion,
  EvaluationDataset,
  EvaluationDetail,
  EvaluationRun,
  TestCase,
} from "./types";

export function EvaluationRunPanel({
  dataset,
  version,
  cases,
  projectPath,
}: {
  dataset: EvaluationDataset;
  version: DatasetVersion;
  cases: TestCase[];
  projectPath: string;
}) {
  const pipelinesPath = projectPath + "/pipelines";
  const evaluationsPath = projectPath + "/evaluations";
  const { collection: pipelines, refresh: refreshPipelines } =
    useCollection<Pipeline>(pipelinesPath);
  const { collection: history, refresh: refreshHistory } =
    useCollection<EvaluationRun>(evaluationsPath);
  const [pipelineId, setPipelineId] = useState("");
  const [runId, setRunId] = useState("");
  const [resultRevision, setResultRevision] = useState(0);
  const action = useAction();
  const pipeline = pipelines?.items.find(({ id }) => id === pipelineId) ?? pipelines?.items[0];
  const runs = (history?.items ?? []).filter((run) => run.datasetVersionId === version.id);
  const selectedRunId = runId || runs[0]?.runId;

  function evaluate(pipelineVersionId: string, judgeModel: string, concurrency: number) {
    if (!pipeline) return;
    void action.run("evaluate", async () => {
      try {
        const result = await request<EvaluationDetail>(
          evaluationsPath,
          jsonRequest("POST", {
            datasetId: dataset.id,
            datasetVersionId: version.id,
            pipelineId: pipeline.id,
            pipelineVersionId,
            judgeModel,
            concurrency,
          }),
        );
        setRunId(result.runId);
        return result.status === "completed"
          ? "Evaluation finished."
          : "Evaluation finished with an incomplete batch. Review its results.";
      } catch (error) {
        if (error instanceof ApiRequestError) {
          const savedRunId = error.headers.get("Evaluation-Run-Id");
          if (savedRunId) setRunId(savedRunId);
        }
        throw error;
      } finally {
        refreshHistory();
        setResultRevision((value) => value + 1);
      }
    });
  }

  return (
    <div className="evaluation-run-panel">
      <section
        className="retrieval-card pipeline-card"
        aria-labelledby="evaluation-execute-heading"
      >
        <div className="section-heading">
          <div>
            <h3 id="evaluation-execute-heading">Run evaluation</h3>
            <p className="muted">
              Dataset v{version.version} · {cases.length} {cases.length === 1 ? "case" : "cases"}
            </p>
          </div>
        </div>
        {pipelines?.error && <LoadError message={pipelines.error} retry={refreshPipelines} />}
        {!pipelines && (
          <p className="muted" role="status">
            Loading pipelines…
          </p>
        )}
        {pipelines && !pipelines.error && !pipeline && (
          <p className="muted">Create and publish a pipeline before running an evaluation.</p>
        )}
        {pipeline && (
          <>
            <label className="retrieval-field">
              Pipeline
              <select
                value={pipeline.id}
                disabled={!!action.pending}
                onChange={(event) => setPipelineId(event.target.value)}
              >
                {pipelines?.items.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <RunForm
              key={pipeline.id}
              versionsPath={pipelinesPath + "/" + encodeURIComponent(pipeline.id) + "/versions"}
              pending={!!action.pending}
              caseCount={cases.length}
              onEvaluate={evaluate}
            />
          </>
        )}
        {action.pending && (
          <div className="notice evaluation-progress" role="status">
            <span className="evaluation-spinner" aria-hidden="true" />
            Evaluating test cases. The batch may take several minutes.
          </div>
        )}
      </section>
      <section
        className="retrieval-card pipeline-card"
        aria-labelledby="evaluation-history-heading"
      >
        <div className="section-heading">
          <h3 id="evaluation-history-heading">Run history</h3>
          <button className="text-button" type="button" onClick={refreshHistory}>
            Refresh history
          </button>
        </div>
        {!history && (
          <p role="status" className="muted">
            Loading evaluation history…
          </p>
        )}
        {history?.error && <LoadError message={history.error} retry={refreshHistory} />}
        {history && !history.error && runs.length === 0 && !selectedRunId && (
          <p className="muted">This dataset version has no evaluation runs yet.</p>
        )}
        {selectedRunId && (
          <>
            <label className="retrieval-field">
              Evaluation run
              <select value={selectedRunId} onChange={(event) => setRunId(event.target.value)}>
                {!runs.some((run) => run.runId === selectedRunId) && (
                  <option value={selectedRunId}>Current evaluation</option>
                )}
                {runs.map((run) => (
                  <option key={run.runId} value={run.runId}>
                    {pipelines?.items.find(({ id }) => id === run.pipelineId)?.name ?? "Pipeline"} ·{" "}
                    {run.status}
                    {run.redactedAt ? " (evidence unavailable)" : ""} ·{" "}
                    {new Date(run.startedAt).toLocaleString()}
                  </option>
                ))}
              </select>
            </label>
            <RunResults
              key={selectedRunId + ":" + resultRevision}
              path={evaluationsPath + "/" + encodeURIComponent(selectedRunId)}
              cases={cases}
            />
          </>
        )}
      </section>
    </div>
  );
}

function RunForm({
  versionsPath,
  pending,
  caseCount,
  onEvaluate,
}: {
  versionsPath: string;
  pending: boolean;
  caseCount: number;
  onEvaluate: (versionId: string, judgeModel: string, concurrency: number) => void;
}) {
  const { collection, refresh } = useCollection<PipelineVersion>(versionsPath);
  const [selectedId, setSelectedId] = useState("");
  const versions = (collection?.items ?? []).filter(
    ({ indexVersionId }) => indexVersionId !== null,
  );
  const selected = versions.find(({ id }) => id === selectedId) ?? versions[0];
  const validCaseCount = caseCount > 0 && caseCount <= 50;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !validCaseCount) return;
    const form = new FormData(event.currentTarget);
    onEvaluate(selected.id, String(form.get("judgeModel")), Number(form.get("concurrency")));
  }

  return (
    <form onSubmit={submit}>
      <fieldset className="retrieval-form" disabled={pending}>
        {collection?.error && <LoadError message={collection.error} retry={refresh} />}
        {!collection && (
          <p className="muted" role="status">
            Loading pipeline versions…
          </p>
        )}
        {collection && !collection.error && !selected && (
          <p className="muted">This pipeline has no version with a published index.</p>
        )}
        <label className="retrieval-field">
          Pipeline version
          <select
            value={selected?.id ?? ""}
            disabled={!selected}
            onChange={(event) => setSelectedId(event.target.value)}
          >
            {!selected && <option value="">Choose a published version</option>}
            {versions.map(({ id, version }) => (
              <option key={id} value={id}>
                Version {version}
              </option>
            ))}
          </select>
        </label>
        {selected && (
          <dl className="pipeline-settings">
            <div>
              <dt>Generation model</dt>
              <dd>{selected.configuration.generation?.model ?? "Unavailable"}</dd>
            </div>
            <div>
              <dt>Top K</dt>
              <dd>{selected.configuration.retrieval?.topK ?? "Unavailable"}</dd>
            </div>
          </dl>
        )}
        <div className="evaluation-run-options">
          <label className="retrieval-field">
            Judge model
            <select name="judgeModel" defaultValue="gpt-6-luna">
              <option value="gpt-6-luna">GPT-6 Luna</option>
              <option value="gpt-6.1-terra">GPT-6.1 Terra</option>
            </select>
          </label>
          <label className="retrieval-field">
            Concurrent cases
            <select name="concurrency" defaultValue="4">
              {[1, 2, 3, 4].map((count) => (
                <option key={count} value={count}>
                  {count}
                </option>
              ))}
            </select>
          </label>
        </div>
        {!validCaseCount && <p className="danger-text">An evaluation requires 1–50 test cases.</p>}
        <button
          className="button primary"
          type="submit"
          disabled={pending || !selected || !validCaseCount || !!collection?.error}
        >
          {pending ? "Evaluating…" : "Run evaluation"}
        </button>
      </fieldset>
    </form>
  );
}
