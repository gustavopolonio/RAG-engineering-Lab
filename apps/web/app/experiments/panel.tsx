"use client";

import { useState, type FormEvent } from "react";
import type { EvaluationRun } from "../evaluation/types";
import { ApiRequestError, jsonRequest, request, type Project } from "../knowledge-base/api";
import { LoadError } from "../knowledge-base/feedback";
import { useAction, useResource } from "../knowledge-base/use-api";
import { ComparisonPanel } from "./comparison-panel";
import { DatasetSelection, PipelineSelection } from "./configuration";
import type {
  Experiment,
  ExperimentExecution,
  SelectedDatasetVersion,
  SelectedPipelineVersion,
} from "./types";

function groupExecutions(runs: EvaluationRun[]) {
  const groups = new Map<string, EvaluationRun[]>();
  for (const run of runs) {
    if (!run.experimentExecutionId) continue;
    const group = groups.get(run.experimentExecutionId) ?? [];
    group.push(run);
    groups.set(run.experimentExecutionId, group);
  }
  return [...groups].map(([id, runs]) => ({ id, runs }));
}

function executionLabel(runs: EvaluationRun[]) {
  const status = runs.some(({ status }) => status === "running")
    ? "Running"
    : runs.some(({ redactedAt }) => redactedAt)
      ? "Evidence unavailable"
      : runs.some(({ status }) => status === "failed")
        ? "Incomplete"
        : "Completed";
  return `${new Date(runs[0].startedAt).toLocaleString()} · ${runs.length} pipeline ${runs.length === 1 ? "run" : "runs"} · ${status}`;
}

export function ExperimentPanel({
  project,
  projectPath,
  experiment,
  path,
  onChange,
}: {
  project: Project;
  projectPath: string;
  experiment: Experiment;
  path: string;
  onChange: () => void;
}) {
  const { resource: dataset, refresh: refreshDataset } = useResource<SelectedDatasetVersion | null>(
    path + "/dataset-version",
  );
  const { resource: pipelines, refresh: refreshPipelines } = useResource<SelectedPipelineVersion[]>(
    path + "/pipeline-versions",
  );
  const { resource: history, refresh: refreshHistory } = useResource<EvaluationRun[]>(
    path + "/runs",
  );
  const [executionId, setExecutionId] = useState("");
  const [datasetDirty, setDatasetDirty] = useState(false);
  const [pipelinesDirty, setPipelinesDirty] = useState(false);
  const [configuring, setConfiguring] = useState(!experiment.datasetVersionLockedAt);
  const action = useAction();
  const pending = !!action.pending;
  const selectedDataset = dataset?.value;
  const selectedPipelines = pipelines?.value;
  const executions = groupExecutions(history?.value ?? []);
  const selectedExecution = executions.find(({ id }) => id === executionId) ?? executions[0];
  const hasActiveRun = (history?.value ?? []).some(({ status }) => status === "running");
  const canExecute =
    !!selectedDataset &&
    !!selectedPipelines?.length &&
    !datasetDirty &&
    !pipelinesDirty &&
    !pending &&
    !hasActiveRun &&
    !!history?.value;

  function saveDataset(datasetVersionId: string | null) {
    void action.run("dataset", async () => {
      await request(path + "/dataset-version", jsonRequest("PUT", { datasetVersionId }));
      setDatasetDirty(false);
      refreshDataset();
      onChange();
      return datasetVersionId ? "Dataset version selected." : "Dataset selection cleared.";
    });
  }

  function savePipelines(pipelineVersionIds: string[]) {
    void action.run("pipelines", async () => {
      await request(path + "/pipeline-versions", jsonRequest("PUT", { pipelineVersionIds }));
      setPipelinesDirty(false);
      refreshPipelines();
      onChange();
      return "Pipeline selection saved.";
    });
  }

  function execute(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canExecute) return;
    const form = new FormData(event.currentTarget);
    void action.run("execute", async () => {
      try {
        const result = await request<ExperimentExecution>(
          path + "/runs",
          jsonRequest("POST", {
            judgeModel: String(form.get("judgeModel")),
            concurrency: Number(form.get("concurrency")),
          }),
        );
        setExecutionId(result.experimentExecutionId);
        setConfiguring(false);
        return result.runs.every(({ status }) => status === "completed")
          ? "Experiment finished."
          : "Experiment finished with incomplete runs.";
      } catch (error) {
        if (error instanceof ApiRequestError) {
          const savedId = error.headers.get("Experiment-Execution-Id");
          if (savedId) setExecutionId(savedId);
        }
        throw error;
      } finally {
        refreshHistory();
        refreshDataset();
        onChange();
      }
    });
  }

  function toggleConfiguration() {
    if (configuring) {
      setDatasetDirty(false);
      setPipelinesDirty(false);
    }
    setConfiguring(!configuring);
  }

  return (
    <section className="workspace-panel" aria-labelledby="experiment-title">
      <div className="workspace-heading">
        <div>
          <p className="workspace-parent">{project.name}</p>
          <h2 id="experiment-title">{experiment.name}</h2>
          {experiment.description && (
            <p className="experiment-description">{experiment.description}</p>
          )}
        </div>
        <button className="button" type="button" disabled={pending} onClick={toggleConfiguration}>
          {configuring ? "Close configuration" : "Configure experiment"}
        </button>
      </div>
      <div className="experiment-panel">
        {dataset?.error && <LoadError message={dataset.error} retry={refreshDataset} />}
        {pipelines?.error && <LoadError message={pipelines.error} retry={refreshPipelines} />}
        {configuring && (
          <section className="retrieval-card pipeline-card" aria-label="Experiment configuration">
            <h3>Configure comparison</h3>
            {selectedDataset === undefined && !dataset?.error && (
              <p className="muted" role="status">
                Loading dataset selection…
              </p>
            )}
            {selectedDataset !== undefined && (
              <DatasetSelection
                projectPath={projectPath}
                selected={selectedDataset}
                locked={!!experiment.datasetVersionLockedAt || executions.length > 0}
                pending={pending}
                onSave={saveDataset}
                onDirty={setDatasetDirty}
              />
            )}
            {selectedPipelines === undefined && !pipelines?.error && (
              <p className="muted" role="status">
                Loading pipeline selection…
              </p>
            )}
            {selectedPipelines !== undefined && (
              <PipelineSelection
                key={selectedPipelines.map(({ pipelineVersionId }) => pipelineVersionId).join(",")}
                projectPath={projectPath}
                selected={selectedPipelines}
                pending={pending}
                onSave={savePipelines}
                onDirty={setPipelinesDirty}
              />
            )}
          </section>
        )}
        <section className="retrieval-card pipeline-card" aria-label="Execute experiment">
          <div className="section-heading">
            <h3>Run experiment</h3>
            <span className="muted">{selectedPipelines?.length ?? 0} selected versions</span>
          </div>
          <dl className="pipeline-settings">
            <div>
              <dt>Saved dataset</dt>
              <dd>
                {selectedDataset
                  ? `${selectedDataset.datasetName} · v${selectedDataset.version}`
                  : "Select a dataset version"}
              </dd>
            </div>
            <div>
              <dt>Saved pipelines</dt>
              <dd>
                {selectedPipelines?.length
                  ? selectedPipelines
                      .map((version) => `${version.pipelineName} v${version.version}`)
                      .join(", ")
                  : "Select pipeline versions"}
              </dd>
            </div>
          </dl>
          {(datasetDirty || pipelinesDirty) && (
            <p className="muted">Save your configuration changes before running.</p>
          )}
          <form className="retrieval-form" onSubmit={execute}>
            <fieldset className="evaluation-run-options" disabled={pending || hasActiveRun}>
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
            </fieldset>
            <button className="button primary" type="submit" disabled={!canExecute}>
              {action.pending === "execute" ? "Evaluating…" : "Run comparison"}
            </button>
          </form>
          {(action.pending === "execute" || hasActiveRun) && (
            <div className="notice evaluation-progress" role="status">
              <span className="evaluation-spinner" aria-hidden="true" />
              Evaluating pipeline versions. Refresh execution history to inspect progress.
            </div>
          )}
        </section>
        <section className="retrieval-card pipeline-card" aria-label="Experiment execution history">
          <div className="section-heading">
            <h3>Execution history</h3>
            <button className="text-button" type="button" onClick={refreshHistory}>
              Refresh history
            </button>
          </div>
          {!history && (
            <p className="muted" role="status">
              Loading execution history…
            </p>
          )}
          {history?.error && <LoadError message={history.error} retry={refreshHistory} />}
          {history?.value && !executions.length && (
            <p className="muted">Run an experiment to compare its results.</p>
          )}
          {selectedExecution && (
            <>
              <label className="retrieval-field">
                Execution
                <select
                  value={selectedExecution.id}
                  onChange={(event) => setExecutionId(event.target.value)}
                >
                  {executions.map(({ id, runs }) => (
                    <option key={id} value={id}>
                      {executionLabel(runs)}
                    </option>
                  ))}
                </select>
              </label>
              <ComparisonPanel
                key={selectedExecution.id}
                projectPath={projectPath}
                path={path + "/executions/" + encodeURIComponent(selectedExecution.id)}
                runs={selectedExecution.runs}
              />
            </>
          )}
        </section>
      </div>
    </section>
  );
}
