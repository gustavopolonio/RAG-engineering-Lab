"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { EvaluationRun } from "../evaluation/types";
import { ApiRequestError, jsonRequest, request } from "../knowledge-base/api";
import { useAction, useCollection, useResource } from "../knowledge-base/use-api";
import { Page } from "../shell/page-frame";
import { useProject } from "../shell/project-context";
import { Busy, EmptyState, LoadError } from "../ui/feedback";
import { groupExecutions } from "./executions";
import { ExperimentResults } from "./experiment-results";
import { ExperimentSetup } from "./experiment-setup";
import { takeQueuedRun, type RunSettings } from "./queued-run";
import type {
  Experiment,
  ExperimentExecution,
  SelectedDatasetVersion,
  SelectedPipelineVersion,
} from "./types";

const progressInterval = 10_000;

export function ExperimentPage() {
  const { experimentId } = useParams<{ experimentId: string }>();
  const { apiPath, pagePath } = useProject();
  const { collection, refresh } = useCollection<Experiment>(apiPath + "/experiments");
  const experiment = collection?.items.find(({ id }) => id === experimentId);

  if (experiment) {
    return (
      <ExperimentWorkspace
        key={experiment.id}
        experiment={experiment}
        path={apiPath + "/experiments/" + encodeURIComponent(experiment.id)}
        onChange={refresh}
      />
    );
  }
  return (
    <Page
      parent={{ label: "Experiments", href: pagePath + "/experiments" }}
      section="Experiment"
      title="Experiment"
    >
      {!collection && <Busy>Loading experiment…</Busy>}
      {collection?.error && <LoadError message={collection.error} retry={refresh} />}
      {collection && !collection.error && (
        <EmptyState
          title="Experiment not found"
          action={
            <Link className="button primary" href={pagePath + "/experiments"}>
              Open experiments
            </Link>
          }
        >
          It may have been deleted.
        </EmptyState>
      )}
    </Page>
  );
}

export type ExperimentState = {
  experiment: Experiment;
  path: string;
  dataset?: SelectedDatasetVersion | null;
  pipelines?: SelectedPipelineVersion[];
  /** The action whose request is running, if any. */
  pending?: string;
  /** True while this page or another one is running the experiment. */
  running: boolean;
  saveDataset: (datasetVersionId: string | null) => void;
  savePipelines: (pipelineVersionIds: string[], onSaved?: () => void) => void;
  execute: (settings: RunSettings) => void;
  refreshHistory: () => void;
};

function ExperimentWorkspace({
  experiment,
  path,
  onChange,
}: {
  experiment: Experiment;
  path: string;
  onChange: () => void;
}) {
  const { pagePath } = useProject();
  const { resource: dataset, refresh: refreshDataset } = useResource<SelectedDatasetVersion | null>(
    path + "/dataset-version",
  );
  const { resource: pipelines, refresh: refreshPipelines } = useResource<SelectedPipelineVersion[]>(
    path + "/pipeline-versions",
  );
  const { collection: history, refresh: refreshHistory } = useCollection<EvaluationRun>(
    path + "/runs",
  );
  const [executionId, setExecutionId] = useState("");
  const { pending, run } = useAction();
  const executions = groupExecutions(history?.items ?? []);
  const execution = executions.find(({ id }) => id === executionId) ?? executions[0];
  const running =
    pending === "execute" || (history?.items ?? []).some(({ status }) => status === "running");

  function saveDataset(datasetVersionId: string | null) {
    void run("dataset", async () => {
      await request(path + "/dataset-version", jsonRequest("PUT", { datasetVersionId }));
      refreshDataset();
      onChange();
      return datasetVersionId ? "Dataset version selected." : "Dataset selection cleared.";
    });
  }

  function savePipelines(pipelineVersionIds: string[], onSaved?: () => void) {
    void run("pipelines", async () => {
      await request(path + "/pipeline-versions", jsonRequest("PUT", { pipelineVersionIds }));
      refreshPipelines();
      onSaved?.();
      return "Pipeline selection saved.";
    });
  }

  function execute(settings: RunSettings) {
    void run("execute", async () => {
      try {
        const result = await request<ExperimentExecution>(
          path + "/runs",
          jsonRequest("POST", settings),
        );
        setExecutionId(result.experimentExecutionId);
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

  useEffect(() => {
    const settings = takeQueuedRun(experiment.id);
    if (settings) execute(settings);
    // The queue empties on the first read, so the run starts once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [experiment.id]);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(refreshHistory, progressInterval);
    return () => clearInterval(timer);
  }, [running, refreshHistory]);

  const state: ExperimentState = {
    experiment,
    path,
    dataset: dataset?.value,
    pipelines: pipelines?.value,
    pending,
    running,
    saveDataset,
    savePipelines,
    execute,
    refreshHistory,
  };
  const problems = (
    <>
      {dataset?.error !== undefined && <LoadError message={dataset.error} retry={refreshDataset} />}
      {pipelines?.error !== undefined && (
        <LoadError message={pipelines.error} retry={refreshPipelines} />
      )}
      {history?.error && <LoadError message={history.error} retry={refreshHistory} />}
    </>
  );

  if (execution) {
    return (
      <ExperimentResults
        state={state}
        executions={executions}
        execution={execution}
        onSelect={setExecutionId}
        problems={problems}
      />
    );
  }
  if (history && !history.error) return <ExperimentSetup state={state} problems={problems} />;
  return (
    <Page
      parent={{ label: "Experiments", href: pagePath + "/experiments" }}
      section={experiment.name}
      title={experiment.name}
      description={experiment.description}
    >
      {!history && <Busy>Loading experiment…</Busy>}
      {problems}
    </Page>
  );
}
