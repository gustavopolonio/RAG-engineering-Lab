"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { jsonRequest, projectsPath, request, type Project } from "../knowledge-base/api";
import { LoadError } from "../knowledge-base/feedback";
import { useAction, useCollection } from "../knowledge-base/use-api";
import { ExperimentPanel } from "./panel";
import type { Experiment } from "./types";

export function ExperimentWorkspace({
  project,
  projectPicker,
}: {
  project: Project;
  projectPicker: ReactNode;
}) {
  const projectPath = projectsPath + "/" + encodeURIComponent(project.id);
  const path = projectPath + "/experiments";
  const { collection, refresh } = useCollection<Experiment>(path);
  const [selectedId, setSelectedId] = useState("");
  const [created, setCreated] = useState<Experiment>();
  const [creating, setCreating] = useState(false);
  const action = useAction();
  const items = collection?.items ?? [];
  const experiments =
    created && !items.some(({ id }) => id === created.id) ? [created, ...items] : items;
  const selected = experiments.find(({ id }) => id === selectedId) ?? experiments[0];

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const description = String(form.get("description") ?? "").trim();
    if (!name) return;
    void action.run("create", async () => {
      const experiment = await request<Experiment>(
        path,
        jsonRequest("POST", { name, description: description || null }),
      );
      setCreated(experiment);
      setSelectedId(experiment.id);
      setCreating(false);
      refresh();
      return "Experiment created.";
    });
  }

  return (
    <>
      <aside className="sidebar" aria-label="Experiment navigation">
        {projectPicker}
        <div className="sidebar-section">
          <div className="section-heading">
            <h2>Project experiments</h2>
            <button
              className="text-button"
              type="button"
              disabled={!!action.pending}
              onClick={() => setCreating(!creating)}
              aria-label={creating ? "Cancel experiment creation" : "New experiment"}
            >
              {creating ? "Cancel" : "+ New"}
            </button>
          </div>
          {creating && (
            <form className="name-form experiment-create-form" onSubmit={create}>
              <label htmlFor="experiment-name">Experiment name</label>
              <input
                id="experiment-name"
                name="name"
                placeholder="Compare Top K"
                required
                disabled={!!action.pending}
              />
              <label htmlFor="experiment-description">Hypothesis (optional)</label>
              <textarea
                id="experiment-description"
                name="description"
                rows={3}
                placeholder="Increasing Top K improves recall"
                disabled={!!action.pending}
              />
              <button className="button primary" type="submit" disabled={!!action.pending}>
                {action.pending ? "Creating…" : "Create experiment"}
              </button>
            </form>
          )}
          {!collection && (
            <p className="muted" role="status">
              Loading experiments…
            </p>
          )}
          {collection?.error && <LoadError message={collection.error} retry={refresh} />}
          {collection && !collection.error && experiments.length === 0 && (
            <p className="muted">No experiments yet.</p>
          )}
          <ul className="collection-list">
            {experiments.map(({ id, name }) => (
              <li key={id}>
                <button
                  type="button"
                  aria-pressed={selected?.id === id}
                  onClick={() => {
                    setSelectedId(id);
                    setCreating(false);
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
        <ExperimentPanel
          key={selected.id}
          project={project}
          projectPath={projectPath}
          experiment={selected}
          path={path + "/" + encodeURIComponent(selected.id)}
          onChange={refresh}
        />
      ) : (
        <section className="workspace-panel empty-workspace" aria-live="polite">
          <span className="file-icon" aria-hidden="true" />
          <h2>
            {!collection
              ? "Loading experiments…"
              : collection.error
                ? "Experiments unavailable"
                : "Create an experiment"}
          </h2>
          {collection && !collection.error && (
            <>
              <p>Evaluate pipeline versions on the same dataset and compare their results.</p>
              <button
                className="button primary"
                type="button"
                onClick={() => {
                  setCreating(true);
                  requestAnimationFrame(() => document.getElementById("experiment-name")?.focus());
                }}
              >
                New experiment
              </button>
            </>
          )}
        </section>
      )}
    </>
  );
}
