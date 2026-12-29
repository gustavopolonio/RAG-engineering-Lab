"use client";

import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";
import { readRunOptions, RunOptions } from "../evaluation/run-options";
import type { DatasetVersion, EvaluationDataset } from "../evaluation/types";
import { useNestedCollection } from "../knowledge-base/use-api";
import { Page } from "../shell/page-frame";
import { useProject } from "../shell/project-context";
import { Facts, PanelHeading } from "../ui/display";
import { Busy, Chip, EmptyState, LoadError } from "../ui/feedback";
import type { ExperimentState } from "./experiment-page";
import type { SelectedDatasetVersion, SelectedPipelineVersion } from "./types";
import { sameVersions, VersionChecklist } from "./version-checklist";

export function savedSelection(
  dataset?: SelectedDatasetVersion | null,
  pipelines?: SelectedPipelineVersion[],
): [label: string, value: string][] {
  return [
    [
      "Saved dataset",
      dataset ? `${dataset.datasetName}, version ${dataset.version}` : "Select a dataset version",
    ],
    [
      "Saved pipelines",
      pipelines?.length
        ? pipelines.map((version) => `${version.pipelineName} v${version.version}`).join(", ")
        : "Select pipeline versions",
    ],
  ];
}

export function ExperimentSetup({
  state,
  problems,
}: {
  state: ExperimentState;
  problems: ReactNode;
}) {
  const { pagePath } = useProject();
  const { dataset, experiment, pending, pipelines, running } = state;
  const [datasetDirty, setDatasetDirty] = useState(false);
  const [pipelinesDirty, setPipelinesDirty] = useState(false);
  const dirty = datasetDirty || pipelinesDirty;
  const canExecute = !!dataset && !!pipelines?.length && !dirty && !pending && !running;
  const experimentsHref = pagePath + "/experiments";

  function execute(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canExecute) state.execute(readRunOptions(new FormData(event.currentTarget)));
  }

  return (
    <Page
      parent={{ label: "Experiments", href: experimentsHref }}
      section={experiment.name}
      title={experiment.name}
      description={experiment.description}
      actions={
        <Link className="button" href={experimentsHref}>
          All experiments
        </Link>
      }
    >
      {problems}
      <div className="columns">
        <div className="wide stack">
          {dataset === undefined ? (
            <Busy>Loading dataset selection…</Busy>
          ) : (
            <DatasetSelection
              key={dataset?.datasetVersionId ?? "unselected"}
              selected={dataset}
              locked={!!experiment.datasetVersionLockedAt}
              pending={!!pending || running}
              onSave={state.saveDataset}
              onDirty={setDatasetDirty}
            />
          )}
          {pipelines === undefined ? (
            <Busy>Loading pipeline selection…</Busy>
          ) : (
            <PipelineSelection
              key={pipelines.map(({ pipelineVersionId }) => pipelineVersionId).join(",")}
              selected={pipelines}
              pending={!!pending || running}
              onSave={state.savePipelines}
              onDirty={setPipelinesDirty}
            />
          )}
        </div>
        <form className="panel" onSubmit={execute}>
          <PanelHeading title="Run experiment" />
          <div className="stack">
            <div className="inset">
              <Facts layout="single" items={savedSelection(dataset, pipelines)} />
            </div>
            <RunOptions disabled={!!pending || running} />
            {dirty && (
              <p className="notice amber" role="status">
                Save your configuration changes before running.
              </p>
            )}
            <button className="button primary" type="submit" disabled={!canExecute}>
              {running ? "Evaluating…" : "Run comparison"}
            </button>
            {running && (
              <>
                <Busy>Evaluating pipeline versions. This can take several minutes.</Busy>
                <button className="button" type="button" onClick={state.refreshHistory}>
                  Refresh
                </button>
              </>
            )}
          </div>
        </form>
      </div>
      {!running && (
        <EmptyState title="No results yet">Run an experiment to compare its results.</EmptyState>
      )}
    </Page>
  );
}

function DatasetSelection({
  selected,
  locked,
  pending,
  onSave,
  onDirty,
}: {
  selected: SelectedDatasetVersion | null;
  locked: boolean;
  pending: boolean;
  onSave: (id: string | null) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const { apiPath, pagePath } = useProject();
  const { collection, refresh } = useNestedCollection<EvaluationDataset, DatasetVersion>(
    apiPath + "/evaluation-datasets",
    "versions",
  );
  const savedVersionId = selected?.datasetVersionId ?? "";
  const [datasetId, setDatasetId] = useState(selected?.datasetId ?? "");
  const [versionId, setVersionId] = useState(savedVersionId);
  const datasets = collection?.items ?? [];
  const versions = datasets.find(({ parent }) => parent.id === datasetId)?.items ?? [];

  function choose(nextDatasetId: string, nextVersionId: string) {
    setDatasetId(nextDatasetId);
    setVersionId(nextVersionId);
    onDirty(nextDatasetId !== (selected?.datasetId ?? "") || nextVersionId !== savedVersionId);
  }

  return (
    <section className="panel" aria-label="Evaluation dataset">
      <PanelHeading
        title="Evaluation dataset"
        aside={
          locked ? <Chip tone="green">Version locked</Chip> : selected ? <Chip>Saved</Chip> : null
        }
      >
        The version is locked after the first run, so results stay comparable.
      </PanelHeading>
      {locked && selected && (
        <p>
          <strong>
            {selected.datasetName}, version {selected.version}
          </strong>
          . Every run uses this dataset version.
        </p>
      )}
      {!locked && (
        <fieldset className="stack" disabled={pending}>
          {!collection && <Busy>Loading datasets…</Busy>}
          {collection?.error && <LoadError message={collection.error} retry={refresh} />}
          {collection && !collection.error && datasets.length === 0 && (
            <div className="notice">
              <span>Publish an evaluation dataset version first.</span>
              <Link className="text-link" href={pagePath + "/datasets"}>
                Open evaluation datasets
              </Link>
            </div>
          )}
          {datasets.length > 0 && (
            <div className="two-columns">
              <label className="field">
                <span>Dataset</span>
                <select
                  value={datasetId}
                  onChange={(event) =>
                    choose(
                      event.target.value,
                      event.target.value === selected?.datasetId ? savedVersionId : "",
                    )
                  }
                >
                  <option value="">Choose a dataset</option>
                  {datasets.map(({ parent }) => (
                    <option key={parent.id} value={parent.id}>
                      {parent.name}
                    </option>
                  ))}
                </select>
              </label>
              {datasetId && (
                <label className="field">
                  <span>Dataset version</span>
                  <select
                    value={versionId}
                    onChange={(event) => choose(datasetId, event.target.value)}
                  >
                    <option value="">
                      {versions.length ? "Choose a version" : "No published versions"}
                    </option>
                    {versions.map(({ id, version }) => (
                      <option key={id} value={id}>
                        Version {version}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}
          <div className="button-row">
            <button
              className="button"
              type="button"
              disabled={!versionId || versionId === savedVersionId}
              onClick={() => onSave(versionId)}
            >
              Save dataset
            </button>
            {selected && (
              <button className="button" type="button" onClick={() => onSave(null)}>
                Clear selection
              </button>
            )}
          </div>
        </fieldset>
      )}
    </section>
  );
}

function PipelineSelection({
  selected,
  pending,
  onSave,
  onDirty,
}: {
  selected: SelectedPipelineVersion[];
  pending: boolean;
  onSave: (ids: string[]) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const savedIds = selected.map(({ pipelineVersionId }) => pipelineVersionId);
  const [draftIds, setDraftIds] = useState(savedIds);

  return (
    <section className="panel" aria-label="Pipeline versions">
      <PanelHeading title="Pipeline versions">{draftIds.length} selected</PanelHeading>
      <fieldset className="stack" disabled={pending}>
        <VersionChecklist
          selectedIds={draftIds}
          onChange={(ids) => {
            setDraftIds(ids);
            onDirty(!sameVersions(ids, savedIds));
          }}
        />
        <div>
          <button
            className="button"
            type="button"
            disabled={sameVersions(draftIds, savedIds)}
            onClick={() => onSave(draftIds)}
          >
            Save pipeline selection
          </button>
        </div>
      </fieldset>
    </section>
  );
}
