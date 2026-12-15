"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { jsonRequest, projectsPath, request, type Project } from "../knowledge-base/api";
import { LoadError } from "../knowledge-base/feedback";
import { NameForm } from "../knowledge-base/name-form";
import { useAction, useCollection } from "../knowledge-base/use-api";
import type { Pipeline } from "./types";
import { PipelineEditor } from "./version-editor";

export function PipelineWorkspace({
  project,
  projectPicker,
}: {
  project: Project;
  projectPicker: ReactNode;
}) {
  const projectPath = projectsPath + "/" + encodeURIComponent(project.id);
  const pipelinesPath = projectPath + "/pipelines";
  const { collection, refresh } = useCollection<Pipeline>(pipelinesPath);
  const [selectedId, setSelectedId] = useState("");
  const [newPipeline, setNewPipeline] = useState<Pipeline>();
  const [creating, setCreating] = useState(false);
  const action = useAction();
  const pipelines = collection?.items ?? [];
  const items =
    newPipeline && !pipelines.some(({ id }) => id === newPipeline.id)
      ? [newPipeline, ...pipelines]
      : pipelines;
  const selected = items.find(({ id }) => id === selectedId) ?? items[0];

  function createPipeline(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    if (!name) return;
    void action.run("create", async () => {
      const created = await request<Pipeline>(pipelinesPath, jsonRequest("POST", { name }));
      openNewPipeline(created);
      return "Pipeline created.";
    });
  }

  function openNewPipeline(pipeline: Pipeline) {
    setNewPipeline(pipeline);
    setSelectedId(pipeline.id);
    setCreating(false);
    refresh();
  }

  function duplicatePipeline(versionsPath: string, versionId: string, name: string) {
    void action.run("duplicate", async () => {
      const { pipeline } = await request<{ pipeline: Pipeline }>(
        versionsPath + "/" + encodeURIComponent(versionId) + "/duplicate",
        jsonRequest("POST", { name }),
      );
      openNewPipeline(pipeline);
      return "Pipeline duplicated.";
    });
  }

  return (
    <>
      <aside className="sidebar" aria-label="Pipeline navigation">
        {projectPicker}
        <div className="sidebar-section">
          <div className="section-heading">
            <h2>Project pipelines</h2>
            <button
              className="text-button"
              type="button"
              disabled={!!action.pending}
              onClick={() => setCreating(!creating)}
            >
              {creating ? "Cancel" : "+ New pipeline"}
            </button>
          </div>
          {creating && (
            <NameForm
              label="Pipeline name"
              submit="Create pipeline"
              pending={!!action.pending}
              onSubmit={createPipeline}
            />
          )}
          {!collection && <p role="status">Loading pipelines…</p>}
          {collection?.error && <LoadError message={collection.error} retry={refresh} />}
          <ul className="collection-list">
            {items.map(({ id, name }) => (
              <li key={id}>
                <button
                  type="button"
                  aria-pressed={id === selected?.id}
                  disabled={!!action.pending}
                  onClick={() => setSelectedId(id)}
                >
                  {name}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </aside>
      {selected ? (
        <PipelineEditor
          key={selected.id}
          name={selected.name}
          projectName={project.name}
          knowledgeBasesPath={projectPath + "/knowledge-bases"}
          versionsPath={pipelinesPath + "/" + encodeURIComponent(selected.id) + "/versions"}
          onDuplicate={duplicatePipeline}
          duplicatePending={!!action.pending}
        />
      ) : (
        <section className="workspace-panel empty-workspace" aria-live="polite">
          <h2>
            {!collection
              ? "Loading pipelines…"
              : collection.error
                ? "Pipelines unavailable"
                : "Create a pipeline"}
          </h2>
          {collection && !collection.error && (
            <p>Use New pipeline to start configuring versions in {project.name}.</p>
          )}
        </section>
      )}
    </>
  );
}
