"use client";

import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";
import { ApiRequestError, jsonRequest, request } from "../knowledge-base/api";
import { useAction, useCollection, useNestedCollection } from "../knowledge-base/use-api";
import type { Pipeline, PipelineVersion } from "../pipelines/types";
import { Facts, PanelHeading } from "../ui/display";
import { Busy, EmptyState, LoadError } from "../ui/feedback";
import { formatDate, modelLabel, plural } from "../ui/format";
import { readRunOptions, RunOptions } from "./run-options";
import { RunResults } from "./run-results";
import type {
  DatasetVersion,
  EvaluationDataset,
  EvaluationDetail,
  EvaluationRun,
  TestCase,
} from "./types";

type RunRequest = {
  pipelineId: string;
  pipelineVersionId: string;
  judgeModel: string;
  concurrency: number;
};

export function EvaluationRunPanel({
  dataset,
  version,
  versionPicker,
  cases,
  projectPath,
  pagePath,
}: {
  dataset: EvaluationDataset;
  version: DatasetVersion;
  versionPicker?: ReactNode;
  cases: TestCase[];
  projectPath: string;
  pagePath: string;
}) {
  const evaluationsPath = projectPath + "/evaluations";
  const pipelines = useNestedCollection<Pipeline, PipelineVersion>(
    projectPath + "/pipelines",
    "versions",
  );
  const { collection: history, refresh: refreshHistory } =
    useCollection<EvaluationRun>(evaluationsPath);
  const [runId, setRunId] = useState("");
  const [resultRevision, setResultRevision] = useState(0);
  const action = useAction();
  const runs = (history?.items ?? []).filter((run) => run.datasetVersionId === version.id);
  const selectedRunId = runId || runs[0]?.runId;

  function pipelineName({ pipelineId, pipelineVersionId }: EvaluationRun) {
    const group = pipelines.collection?.items.find(({ parent }) => parent.id === pipelineId);
    const number = group?.items.find(({ id }) => id === pipelineVersionId)?.version;
    return (group?.parent.name ?? "Pipeline") + (number ? " v" + number : "");
  }

  function refreshResults() {
    refreshHistory();
    setResultRevision((value) => value + 1);
  }

  function evaluate(options: RunRequest) {
    void action.run("evaluate", async () => {
      try {
        const result = await request<EvaluationDetail>(
          evaluationsPath,
          jsonRequest("POST", {
            datasetId: dataset.id,
            datasetVersionId: version.id,
            ...options,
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
        refreshResults();
      }
    });
  }

  const selectedRun = runs.find((run) => run.runId === selectedRunId);

  return (
    <div className="columns">
      <section className="panel" aria-label="Run evaluation">
        <PanelHeading title="Run evaluation">
          Dataset version {version.version}, {plural(cases.length, "case")}.
        </PanelHeading>
        <div className="stack">
          {versionPicker}
          {!pipelines.collection && <Busy>Loading pipelines…</Busy>}
          {pipelines.collection?.error && (
            <LoadError message={pipelines.collection.error} retry={pipelines.refresh} />
          )}
          {pipelines.collection &&
            !pipelines.collection.error &&
            (pipelines.collection.items.length ? (
              <RunForm
                pipelines={pipelines.collection.items}
                pending={!!action.pending}
                caseCount={cases.length}
                onEvaluate={evaluate}
              />
            ) : (
              <div className="notice">
                <span>Create and publish a pipeline before running an evaluation.</span>
                <Link className="text-link" href={pagePath + "/pipelines"}>
                  Open pipelines
                </Link>
              </div>
            ))}
          {action.pending && (
            <Busy>Evaluating test cases. The batch may take several minutes.</Busy>
          )}
          <p className="muted">
            To compare several versions,{" "}
            <Link className="text-link" href={pagePath + "/experiments"}>
              create an experiment
            </Link>
            .
          </p>
        </div>
      </section>
      <div className="wider stack">
        {!history && <Busy>Loading evaluation history…</Busy>}
        {history?.error && <LoadError message={history.error} retry={refreshHistory} />}
        {history && !history.error && !selectedRunId && (
          <EmptyState
            title="No evaluation runs yet"
            action={
              <button className="button" type="button" onClick={refreshResults}>
                Refresh
              </button>
            }
          >
            Run this dataset version against a pipeline to see its scores.
          </EmptyState>
        )}
        {selectedRunId && (
          <RunResults
            key={selectedRunId + ":" + resultRevision}
            path={evaluationsPath + "/" + encodeURIComponent(selectedRunId)}
            name={selectedRun ? pipelineName(selectedRun) : "Current evaluation"}
            cases={cases}
            actions={
              <>
                <select
                  className="picker"
                  aria-label="Evaluation run"
                  value={selectedRunId}
                  onChange={(event) => setRunId(event.target.value)}
                >
                  {!selectedRun && <option value={selectedRunId}>Current evaluation</option>}
                  {runs.map((run) => (
                    <option key={run.runId} value={run.runId}>
                      {pipelineName(run)}, {formatDate(run.startedAt)}, {run.status}
                      {run.redactedAt ? " (evidence unavailable)" : ""}
                    </option>
                  ))}
                </select>
                <button className="button" type="button" onClick={refreshResults}>
                  Refresh
                </button>
              </>
            }
          />
        )}
      </div>
    </div>
  );
}

function RunForm({
  pipelines,
  pending,
  caseCount,
  onEvaluate,
}: {
  pipelines: { parent: Pipeline; items: PipelineVersion[] }[];
  pending: boolean;
  caseCount: number;
  onEvaluate: (options: RunRequest) => void;
}) {
  const [pipelineId, setPipelineId] = useState("");
  const [versionId, setVersionId] = useState("");
  const group = pipelines.find(({ parent }) => parent.id === pipelineId) ?? pipelines[0];
  const versions = group.items.filter(({ indexVersionId }) => indexVersionId !== null);
  const selected = versions.find(({ id }) => id === versionId) ?? versions[0];
  const validCaseCount = caseCount > 0 && caseCount <= 50;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !validCaseCount) return;
    onEvaluate({
      pipelineId: group.parent.id,
      pipelineVersionId: selected.id,
      ...readRunOptions(new FormData(event.currentTarget)),
    });
  }

  return (
    <form onSubmit={submit}>
      <fieldset className="stack" disabled={pending}>
        <label className="field">
          <span>Pipeline</span>
          <select value={group.parent.id} onChange={(event) => setPipelineId(event.target.value)}>
            {pipelines.map(({ parent }) => (
              <option key={parent.id} value={parent.id}>
                {parent.name}
              </option>
            ))}
          </select>
        </label>
        {selected ? (
          <>
            <label className="field">
              <span>Pipeline version</span>
              <select value={selected.id} onChange={(event) => setVersionId(event.target.value)}>
                {versions.map(({ id, version }) => (
                  <option key={id} value={id}>
                    Version {version}
                  </option>
                ))}
              </select>
            </label>
            <div className="inset">
              <Facts
                items={[
                  ["Generation model", modelLabel(selected.configuration.generation?.model)],
                  ["Top K", selected.configuration.retrieval?.topK ?? "Unavailable"],
                ]}
              />
            </div>
          </>
        ) : (
          <p className="notice">This pipeline has no version with a published index.</p>
        )}
        <RunOptions />
        {!validCaseCount && <p className="notice red">An evaluation requires 1–50 test cases.</p>}
        <button className="button primary" type="submit" disabled={!selected || !validCaseCount}>
          {pending ? "Evaluating…" : "Run evaluation"}
        </button>
      </fieldset>
    </form>
  );
}
