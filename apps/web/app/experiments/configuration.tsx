"use client";

import { useState } from "react";
import type { DatasetVersion, EvaluationDataset } from "../evaluation/types";
import { LoadError } from "../knowledge-base/feedback";
import { useCollection } from "../knowledge-base/use-api";
import type { Pipeline, PipelineVersion } from "../pipelines/types";
import type { SelectedDatasetVersion, SelectedPipelineVersion } from "./types";

export function DatasetSelection({
  projectPath,
  selected,
  locked,
  pending,
  onSave,
  onDirty,
}: {
  projectPath: string;
  selected: SelectedDatasetVersion | null;
  locked: boolean;
  pending: boolean;
  onSave: (id: string | null) => void;
  onDirty: (dirty: boolean) => void;
}) {
  return (
    <div className="experiment-configuration-section">
      <div className="section-heading">
        <h4>Evaluation dataset</h4>
        {locked && <span className="status ready">Version locked</span>}
      </div>
      {selected && (
        <p className="experiment-selection-label">
          {selected.datasetName} <span className="status">v{selected.version}</span>
        </p>
      )}
      {locked ? (
        <p className="muted">All executions use this dataset version.</p>
      ) : (
        <DatasetPicker
          key={selected?.datasetVersionId ?? "unselected"}
          projectPath={projectPath}
          selected={selected}
          pending={pending}
          onSave={onSave}
          onDirty={onDirty}
        />
      )}
    </div>
  );
}

function DatasetPicker({
  projectPath,
  selected,
  pending,
  onSave,
  onDirty,
}: {
  projectPath: string;
  selected: SelectedDatasetVersion | null;
  pending: boolean;
  onSave: (id: string | null) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const path = projectPath + "/evaluation-datasets";
  const { collection, refresh } = useCollection<EvaluationDataset>(path);
  const [datasetId, setDatasetId] = useState(selected?.datasetId ?? "");

  return (
    <fieldset className="experiment-picker" disabled={pending}>
      {collection?.error && <LoadError message={collection.error} retry={refresh} />}
      {!collection && (
        <p className="muted" role="status">
          Loading datasets…
        </p>
      )}
      {collection && !collection.error && !collection.items.length && (
        <p className="muted">Publish an evaluation dataset version in Evaluation datasets.</p>
      )}
      <label className="retrieval-field">
        Dataset
        <select
          value={datasetId}
          onChange={(event) => {
            setDatasetId(event.target.value);
            onDirty(event.target.value !== (selected?.datasetId ?? ""));
          }}
          disabled={!collection || !!collection.error}
        >
          <option value="">Choose a dataset</option>
          {collection?.items.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {datasetId && (
        <DatasetVersionPicker
          key={datasetId}
          path={path + "/" + encodeURIComponent(datasetId) + "/versions"}
          selectedId={selected?.datasetId === datasetId ? selected.datasetVersionId : ""}
          onSave={onSave}
          onDirty={(dirty) => onDirty(dirty || datasetId !== (selected?.datasetId ?? ""))}
        />
      )}
      {selected && (
        <button className="text-button" type="button" onClick={() => onSave(null)}>
          Clear dataset selection
        </button>
      )}
    </fieldset>
  );
}

function DatasetVersionPicker({
  path,
  selectedId,
  onSave,
  onDirty,
}: {
  path: string;
  selectedId: string;
  onSave: (id: string) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const { collection, refresh } = useCollection<DatasetVersion>(path);
  const [versionId, setVersionId] = useState(selectedId);
  return (
    <>
      {collection?.error && <LoadError message={collection.error} retry={refresh} />}
      <label className="retrieval-field">
        Dataset version
        <select
          value={versionId}
          disabled={!collection || !!collection.error}
          onChange={(event) => {
            setVersionId(event.target.value);
            onDirty(event.target.value !== selectedId);
          }}
        >
          <option value="">Choose a version</option>
          {collection?.items.map(({ id, version }) => (
            <option key={id} value={id}>
              Version {version}
            </option>
          ))}
        </select>
      </label>
      <button
        className="button"
        type="button"
        disabled={!versionId || versionId === selectedId || !!collection?.error}
        onClick={() => onSave(versionId)}
      >
        Save dataset
      </button>
    </>
  );
}

export function PipelineSelection({
  projectPath,
  selected,
  pending,
  onSave,
  onDirty,
}: {
  projectPath: string;
  selected: SelectedPipelineVersion[];
  pending: boolean;
  onSave: (ids: string[]) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const path = projectPath + "/pipelines";
  const { collection, refresh } = useCollection<Pipeline>(path);
  const savedIds = selected.map(({ pipelineVersionId }) => pipelineVersionId);
  const [draftIds, setDraftIds] = useState(savedIds);
  const dirty =
    draftIds.length !== savedIds.length || draftIds.some((id) => !savedIds.includes(id));

  function toggle(id: string, checked: boolean) {
    const next = checked ? [...draftIds, id] : draftIds.filter((value) => value !== id);
    setDraftIds(next);
    onDirty(next.length !== savedIds.length || next.some((value) => !savedIds.includes(value)));
  }

  return (
    <div className="experiment-configuration-section">
      <div className="section-heading">
        <h4>Pipeline versions</h4>
        <span className="muted">{draftIds.length} selected</span>
      </div>
      {!collection && (
        <p className="muted" role="status">
          Loading pipelines…
        </p>
      )}
      {collection?.error && <LoadError message={collection.error} retry={refresh} />}
      {collection && !collection.error && !collection.items.length && (
        <p className="muted">Publish pipeline versions in Pipelines first.</p>
      )}
      <fieldset className="experiment-picker" disabled={pending}>
        <div className="experiment-version-options">
          {collection?.items.map((pipeline) => (
            <PipelineVersionOptions
              key={pipeline.id}
              pipeline={pipeline}
              path={path + "/" + encodeURIComponent(pipeline.id) + "/versions"}
              selectedIds={draftIds}
              onToggle={toggle}
            />
          ))}
        </div>
        <button
          className="button"
          type="button"
          disabled={!dirty || !!collection?.error}
          onClick={() => onSave(draftIds)}
        >
          Save pipeline selection
        </button>
      </fieldset>
    </div>
  );
}

function PipelineVersionOptions({
  pipeline,
  path,
  selectedIds,
  onToggle,
}: {
  pipeline: Pipeline;
  path: string;
  selectedIds: string[];
  onToggle: (id: string, checked: boolean) => void;
}) {
  const { collection, refresh } = useCollection<PipelineVersion>(path);
  const versions = collection?.items.filter(({ indexVersionId }) => indexVersionId !== null) ?? [];
  return (
    <div className="experiment-pipeline-options">
      <h5>{pipeline.name}</h5>
      {collection?.error && <LoadError message={collection.error} retry={refresh} />}
      {!collection && (
        <p className="muted" role="status">
          Loading versions…
        </p>
      )}
      {collection && !collection.error && !versions.length && (
        <p className="muted">No indexed versions.</p>
      )}
      {versions.map(({ id, version, configuration }) => (
        <label className="experiment-version-option" key={id}>
          <input
            type="checkbox"
            checked={selectedIds.includes(id)}
            onChange={(event) => onToggle(id, event.target.checked)}
          />
          <span>
            <strong>Version {version}</strong>
            <small>
              {configuration.generation?.model ?? "Generation model unavailable"} · Top K{" "}
              {configuration.retrieval?.topK ?? "—"}
            </small>
          </span>
        </label>
      ))}
    </div>
  );
}
