"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { jsonRequest, projectsPath, request, type Project } from "../knowledge-base/api";
import { LoadError } from "../knowledge-base/feedback";
import { NameForm } from "../knowledge-base/name-form";
import { useAction, useCollection } from "../knowledge-base/use-api";
import { DatasetEditor } from "./dataset-editor";
import type { EvaluationDataset } from "./types";

export function EvaluationWorkspace({
  project,
  projectPicker,
}: {
  project: Project;
  projectPicker: ReactNode;
}) {
  const projectPath = projectsPath + "/" + encodeURIComponent(project.id);
  const datasetsPath = projectPath + "/evaluation-datasets";
  const { collection, refresh } = useCollection<EvaluationDataset>(datasetsPath);
  const [selectedId, setSelectedId] = useState("");
  const [saved, setSaved] = useState<EvaluationDataset>();
  const [removedId, setRemovedId] = useState("");
  const [editor, setEditor] = useState<"create" | "rename" | "delete">();
  const action = useAction();
  const datasets = (collection?.items ?? []).filter(({ id }) => id !== removedId);
  const items = saved ? [saved, ...datasets.filter(({ id }) => id !== saved.id)] : datasets;
  const selected = items.find(({ id }) => id === selectedId) ?? items[0];
  const selectedPath = selected ? datasetsPath + "/" + encodeURIComponent(selected.id) : "";

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    if (!name) return;
    void action.run("save", async () => {
      const renaming = editor === "rename" && selected;
      const dataset = await request<EvaluationDataset>(
        renaming ? selectedPath : datasetsPath,
        jsonRequest(renaming ? "PATCH" : "POST", { name }),
      );
      setSaved(dataset);
      setSelectedId(dataset.id);
      setEditor(undefined);
      refresh();
      return renaming ? "Dataset renamed." : "Dataset created.";
    });
  }

  function remove() {
    if (!selected) return;
    void action.run("delete", async () => {
      await request<void>(selectedPath, { method: "DELETE" });
      setRemovedId(selected.id);
      if (saved?.id === selected.id) setSaved(undefined);
      setSelectedId("");
      setEditor(undefined);
      refresh();
      return "Dataset deleted.";
    });
  }

  return (
    <>
      <aside className="sidebar" aria-label="Evaluation dataset navigation">
        {projectPicker}
        <div className="sidebar-section">
          <div className="section-heading">
            <h2>Project datasets</h2>
            <button
              className="text-button"
              type="button"
              disabled={!!action.pending}
              onClick={() => setEditor(editor === "create" ? undefined : "create")}
            >
              {editor === "create" ? "Cancel" : "+ New dataset"}
            </button>
          </div>
          {editor === "create" && (
            <NameForm
              label="Dataset name"
              submit="Create dataset"
              pending={!!action.pending}
              onSubmit={save}
            />
          )}
          {!collection && (
            <p role="status" className="muted">
              Loading datasets…
            </p>
          )}
          {collection?.error && <LoadError message={collection.error} retry={refresh} />}
          {collection && !collection.error && items.length === 0 && (
            <p className="muted">No datasets yet.</p>
          )}
          <ul className="collection-list">
            {items.map(({ id, name }) => (
              <li key={id}>
                <button
                  type="button"
                  aria-pressed={selected?.id === id}
                  disabled={!!action.pending}
                  onClick={() => {
                    setSelectedId(id);
                    setEditor(undefined);
                  }}
                >
                  <span className="collection-icon" aria-hidden="true" />
                  <span>{name}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </aside>
      {selected ? (
        <section className="workspace-panel" aria-labelledby="evaluation-dataset-title">
          <div className="workspace-heading">
            <div>
              <p className="workspace-parent">{project.name}</p>
              <h2 id="evaluation-dataset-title">{selected.name}</h2>
            </div>
            <div className="button-row">
              <button
                className="button"
                type="button"
                disabled={!!action.pending}
                onClick={() => setEditor(editor === "rename" ? undefined : "rename")}
              >
                Rename
              </button>
              <button
                className="button danger"
                type="button"
                disabled={!!action.pending}
                onClick={() => setEditor(editor === "delete" ? undefined : "delete")}
              >
                Delete dataset
              </button>
            </div>
          </div>
          {editor === "rename" && (
            <NameForm
              key={selected.id}
              label="Rename dataset"
              submit="Save name"
              value={selected.name}
              pending={!!action.pending}
              onSubmit={save}
            />
          )}
          {editor === "delete" && (
            <div className="confirmation">
              <p>
                Delete <strong>{selected.name}</strong> and all its versions and evaluation results?
              </p>
              <div className="button-row">
                <button
                  className="button"
                  type="button"
                  disabled={!!action.pending}
                  onClick={() => setEditor(undefined)}
                >
                  Cancel
                </button>
                <button
                  className="button danger-fill"
                  type="button"
                  disabled={!!action.pending}
                  onClick={remove}
                >
                  Delete dataset
                </button>
              </div>
            </div>
          )}
          <DatasetEditor
            key={selected.id}
            dataset={selected}
            projectPath={projectPath}
            versionsPath={selectedPath + "/versions"}
          />
        </section>
      ) : (
        <section className="workspace-panel empty-workspace" aria-live="polite">
          <span className="file-icon" aria-hidden="true" />
          <h2>
            {!collection
              ? "Loading datasets…"
              : collection.error
                ? "Datasets unavailable"
                : "Create an evaluation dataset"}
          </h2>
          {collection && !collection.error && (
            <>
              <p>Group test questions and their expectations into a versioned dataset.</p>
              <button
                className="button primary"
                type="button"
                onClick={() => {
                  setEditor("create");
                  requestAnimationFrame(() => document.getElementById("dataset-name")?.focus());
                }}
              >
                New dataset
              </button>
            </>
          )}
        </section>
      )}
    </>
  );
}
