"use client";

import { useState } from "react";
import { jsonRequest, request } from "../knowledge-base/api";
import { useAction, useCollection } from "../knowledge-base/use-api";
import { Page } from "../shell/page-frame";
import { useProject } from "../shell/project-context";
import { useSelection } from "../shell/use-selection";
import { ConfirmDialog, NameDialog } from "../ui/dialog";
import { Tabs } from "../ui/display";
import { Busy, EmptyState, LoadError } from "../ui/feedback";
import { DatasetVersions, type DatasetView } from "./dataset-versions";
import type { EvaluationDataset } from "./types";

export function DatasetPage() {
  const { apiPath, pagePath } = useProject();
  const datasetsPath = apiPath + "/evaluation-datasets";
  const { collection, refresh } = useCollection<EvaluationDataset>(datasetsPath);
  const { selection, select } = useSelection();
  const [saved, setSaved] = useState<EvaluationDataset>();
  const [removedId, setRemovedId] = useState("");
  const [editor, setEditor] = useState<"create" | "rename" | "delete">();
  const [view, setView] = useState<DatasetView>("cases");
  const [drafting, setDrafting] = useState(false);
  const action = useAction();
  const datasets = (collection?.items ?? []).filter(({ id }) => id !== removedId);
  const items =
    saved && !datasets.some(({ id }) => id === saved.id)
      ? [saved, ...datasets]
      : datasets.map((dataset) => (dataset.id === saved?.id ? saved : dataset));
  const selected = items.find(({ id }) => id === selection("dataset")) ?? items[0];
  const selectedPath = selected ? datasetsPath + "/" + encodeURIComponent(selected.id) : "";

  function open(datasetId: string) {
    select({ dataset: datasetId });
    setView("cases");
    setDrafting(false);
  }

  function save(name: string) {
    void action.run("save", async () => {
      const renaming = editor === "rename" && selected;
      const dataset = await request<EvaluationDataset>(
        renaming ? selectedPath : datasetsPath,
        jsonRequest(renaming ? "PATCH" : "POST", { name }),
      );
      setSaved(dataset);
      if (!renaming) open(dataset.id);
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
      open("");
      setEditor(undefined);
      refresh();
      return "Dataset deleted.";
    });
  }

  return (
    <Page
      section="Evaluation datasets"
      title={selected?.name ?? "Evaluation datasets"}
      description="Test questions with expected answers, used to score your pipelines."
      actions={
        <>
          {selected && (
            <>
              <select
                className="picker"
                aria-label="Dataset"
                value={selected.id}
                disabled={drafting}
                onChange={(event) => open(event.target.value)}
              >
                {items.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
              <button className="button" type="button" onClick={() => setEditor("rename")}>
                Rename
              </button>
              <button
                className="button danger"
                type="button"
                disabled={drafting}
                onClick={() => setEditor("delete")}
              >
                Delete
              </button>
            </>
          )}
          <button
            className="button primary"
            type="button"
            disabled={drafting}
            onClick={() => setEditor("create")}
          >
            New dataset
          </button>
        </>
      }
      tabs={
        selected &&
        !drafting && (
          <Tabs<DatasetView>
            label="Dataset views"
            choices={[
              { id: "cases", label: "Test cases" },
              { id: "evaluate", label: "Evaluate" },
            ]}
            value={view}
            onChange={setView}
          />
        )
      }
    >
      {!collection && <Busy>Loading datasets…</Busy>}
      {collection?.error && <LoadError message={collection.error} retry={refresh} />}
      {collection && !collection.error && !selected && (
        <EmptyState
          title="Create an evaluation dataset"
          action={
            <button className="button primary" type="button" onClick={() => setEditor("create")}>
              New dataset
            </button>
          }
        >
          A dataset holds the questions and expected answers used to score your pipelines.
        </EmptyState>
      )}
      {selected && (
        <DatasetVersions
          key={selected.id}
          dataset={selected}
          projectPath={apiPath}
          pagePath={pagePath}
          versionsPath={selectedPath + "/versions"}
          view={view}
          setView={setView}
          drafting={drafting}
          setDrafting={setDrafting}
        />
      )}
      {(editor === "create" || (editor === "rename" && selected)) && (
        <NameDialog
          title={editor === "create" ? "New dataset" : "Rename dataset"}
          label="Dataset name"
          submit={editor === "create" ? "Create dataset" : "Save name"}
          value={editor === "rename" ? selected?.name : undefined}
          placeholder="Return questions"
          pending={!!action.pending}
          onSave={save}
          onClose={() => setEditor(undefined)}
        />
      )}
      {editor === "delete" && selected && (
        <ConfirmDialog
          title="Delete this dataset?"
          confirm="Delete dataset"
          pending={!!action.pending}
          onConfirm={remove}
          onClose={() => setEditor(undefined)}
        >
          <strong>{selected.name}</strong>, all its versions and their evaluation results will be
          deleted. You can’t undo this.
        </ConfirmDialog>
      )}
    </Page>
  );
}
