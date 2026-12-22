"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { EvaluationWorkspace } from "../evaluation/workspace";
import { ExperimentWorkspace } from "../experiments/workspace";
import { PipelineWorkspace } from "../pipelines/workspace";
import { RetrievalPanel } from "../retrieval/panel";
import { jsonRequest, projectsPath, request, type KnowledgeBase, type Project } from "./api";
import { LoadError } from "./feedback";
import { NameForm } from "./name-form";
import { SourcePanel } from "./sources";
import { useAction, useCollection } from "./use-api";

export function KnowledgeBaseWorkspace() {
  const { collection, refresh } = useCollection<Project>(projectsPath);
  const [selectedId, setSelectedId] = useState("");
  const [creating, setCreating] = useState(false);
  const [workspace, setWorkspace] = useState<
    "knowledge-bases" | "pipelines" | "evaluation" | "experiments"
  >("knowledge-bases");
  const action = useAction();
  const projects = collection?.items ?? [];
  const project = projects.find(({ id }) => id === selectedId) ?? projects[0];

  function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    if (!name) return;
    void action.run("project", async () => {
      const created = await request<Project>(projectsPath, jsonRequest("POST", { name }));
      setSelectedId(created.id);
      setCreating(false);
      refresh();
      return "Project created.";
    });
  }

  const projectPicker = (
    <div className="sidebar-section">
      <div className="section-heading">
        <label htmlFor="project-select">Project</label>
        <button className="text-button" type="button" onClick={() => setCreating(!creating)}>
          {creating ? "Cancel" : "+ New project"}
        </button>
      </div>
      <select
        id="project-select"
        value={project?.id ?? ""}
        onChange={(event) => setSelectedId(event.target.value)}
        disabled={!project}
      >
        {!project && <option value="">Choose a project</option>}
        {projects.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
      {creating && (
        <NameForm
          label="Project name"
          submit="Create project"
          pending={!!action.pending}
          onSubmit={createProject}
        />
      )}
      {collection?.error && <LoadError message={collection.error} retry={refresh} />}
    </div>
  );

  return (
    <>
      <header className="app-header">
        <div className="app-header-inner">
          <span className="brand-symbol" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </span>
          <span className="brand-name">RAG Engineering Lab</span>
        </div>
      </header>
      <main className="dashboard">
        <div className="page-heading">
          <h1>
            {workspace === "pipelines"
              ? "Pipelines"
              : workspace === "evaluation"
                ? "Evaluation datasets"
                : workspace === "experiments"
                  ? "Experiments"
                  : "Knowledge bases"}
          </h1>
          <p>
            {workspace === "pipelines"
              ? "Configure a pipeline and publish versions for your experiments."
              : workspace === "evaluation"
                ? "Define test cases and evaluate your published pipeline versions."
                : workspace === "experiments"
                  ? "Compare pipeline configurations against a shared evaluation dataset."
                  : "Manage the source files your RAG pipelines can use."}
          </p>
        </div>
        <nav className="workspace-views workspace-navigation" aria-label="Workspace">
          <button
            type="button"
            aria-pressed={workspace === "knowledge-bases"}
            onClick={() => setWorkspace("knowledge-bases")}
          >
            Knowledge bases
          </button>
          <button
            type="button"
            aria-pressed={workspace === "pipelines"}
            onClick={() => setWorkspace("pipelines")}
          >
            Pipelines
          </button>
          <button
            type="button"
            aria-pressed={workspace === "evaluation"}
            onClick={() => setWorkspace("evaluation")}
          >
            Evaluation datasets
          </button>
          <button
            type="button"
            aria-pressed={workspace === "experiments"}
            onClick={() => setWorkspace("experiments")}
          >
            Experiments
          </button>
        </nav>
        <div className="workspace-grid">
          {project ? (
            workspace === "pipelines" ? (
              <PipelineWorkspace key={project.id} project={project} projectPicker={projectPicker} />
            ) : workspace === "evaluation" ? (
              <EvaluationWorkspace
                key={project.id}
                project={project}
                projectPicker={projectPicker}
              />
            ) : workspace === "experiments" ? (
              <ExperimentWorkspace
                key={project.id}
                project={project}
                projectPicker={projectPicker}
              />
            ) : (
              <ProjectKnowledgeBases
                key={project.id}
                project={project}
                projectPicker={projectPicker}
              />
            )
          ) : (
            <aside className="sidebar" aria-label="Workspace navigation">
              {projectPicker}
            </aside>
          )}
          {!project && (
            <section className="workspace-panel empty-workspace" aria-live="polite">
              <span className="file-icon" aria-hidden="true" />
              <h2>
                {!collection
                  ? "Loading projects…"
                  : collection.error
                    ? "Projects unavailable"
                    : "Create your first project"}
              </h2>
              {collection && !collection.error && (
                <>
                  <p>A project groups the knowledge bases and documents for your experiments.</p>
                  {!creating && (
                    <button
                      className="button primary"
                      type="button"
                      onClick={() => {
                        setCreating(true);
                        requestAnimationFrame(() =>
                          document.getElementById("project-name")?.focus(),
                        );
                      }}
                    >
                      Create project
                    </button>
                  )}
                </>
              )}
            </section>
          )}
        </div>
      </main>
    </>
  );
}

function ProjectKnowledgeBases({
  project,
  projectPicker,
}: {
  project: Project;
  projectPicker: ReactNode;
}) {
  const projectPath = projectsPath + "/" + encodeURIComponent(project.id);
  const basePath = projectPath + "/knowledge-bases";
  const { collection, refresh } = useCollection<KnowledgeBase>(basePath);
  const [selectedId, setSelectedId] = useState("");
  const [editor, setEditor] = useState<"create" | "rename" | "delete">();
  const [view, setView] = useState<"sources" | "retrieval">("sources");
  const action = useAction();
  const knowledgeBases = collection?.items ?? [];
  const selected = knowledgeBases.find(({ id }) => id === selectedId) ?? knowledgeBases[0];
  const selectedPath = selected ? basePath + "/" + encodeURIComponent(selected.id) : "";

  function changeKnowledgeBase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    if (!name) return;
    void action.run("save", async () => {
      const renaming = editor === "rename" && selected;
      const path = renaming ? basePath + "/" + encodeURIComponent(selected.id) : basePath;
      const saved = await request<KnowledgeBase>(
        path,
        jsonRequest(renaming ? "PATCH" : "POST", { name }),
      );
      setSelectedId(saved.id);
      setEditor(undefined);
      refresh();
      return renaming ? "Knowledge base renamed." : "Knowledge base created.";
    });
  }

  function removeKnowledgeBase() {
    if (!selected) return;
    void action.run("delete", async () => {
      await request<void>(basePath + "/" + encodeURIComponent(selected.id), { method: "DELETE" });
      setEditor(undefined);
      refresh();
      return "Knowledge base deleted.";
    });
  }

  return (
    <>
      <aside className="sidebar" aria-label="Workspace navigation">
        {projectPicker}
        <div
          className="sidebar-section collections"
          aria-label="Knowledge bases in the selected project"
        >
          <div className="section-heading">
            <h2>Collections</h2>
            <button
              className="text-button"
              type="button"
              disabled={!!action.pending}
              onClick={() => setEditor(editor === "create" ? undefined : "create")}
            >
              {editor === "create" ? "Cancel" : "+ New base"}
            </button>
          </div>
          {editor === "create" && (
            <NameForm
              label="Knowledge base name"
              submit="Create knowledge base"
              pending={!!action.pending}
              onSubmit={changeKnowledgeBase}
            />
          )}
          {!collection && <p className="muted">Loading collections…</p>}
          {collection?.error && <LoadError message={collection.error} retry={refresh} />}
          {collection && !collection.error && knowledgeBases.length === 0 && (
            <p className="muted">No knowledge bases yet.</p>
          )}
          <ul className="collection-list">
            {knowledgeBases.map(({ id, name }) => (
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
        <section className="workspace-panel" aria-labelledby="collection-title">
          <div className="workspace-heading">
            <div>
              <p className="workspace-parent">{project.name}</p>
              <h2 id="collection-title">{selected.name}</h2>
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
                Delete base
              </button>
            </div>
          </div>
          {editor === "rename" && (
            <NameForm
              key={selected.id}
              label="Rename knowledge base"
              submit="Save name"
              value={selected.name}
              pending={!!action.pending}
              onSubmit={changeKnowledgeBase}
            />
          )}
          {editor === "delete" && (
            <div className="confirmation">
              <p>
                Delete <strong>{selected.name}</strong>?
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
                  onClick={removeKnowledgeBase}
                >
                  {action.pending ? "Deleting…" : "Delete knowledge base"}
                </button>
              </div>
            </div>
          )}
          <nav className="workspace-views" aria-label="Knowledge base views">
            <button
              type="button"
              aria-pressed={view === "sources"}
              onClick={() => setView("sources")}
            >
              Sources
            </button>
            <button
              type="button"
              aria-pressed={view === "retrieval"}
              onClick={() => setView("retrieval")}
            >
              Retrieval
            </button>
          </nav>
          {view === "sources" ? (
            <SourcePanel key={selected.id} path={selectedPath + "/documents"} />
          ) : (
            <RetrievalPanel
              key={selected.id}
              projectPath={projectPath}
              knowledgeBasePath={selectedPath}
            />
          )}
        </section>
      ) : (
        <section className="workspace-panel empty-workspace" aria-live="polite">
          <span className="file-icon" aria-hidden="true" />
          <h2>
            {!collection
              ? "Loading knowledge bases…"
              : collection.error
                ? "Knowledge bases unavailable"
                : "Create a knowledge base"}
          </h2>
          {collection && !collection.error && (
            <>
              <p>Add a collection to {project.name} to start uploading source files.</p>
              <button
                className="button primary"
                type="button"
                onClick={() => {
                  setEditor("create");
                  requestAnimationFrame(() =>
                    document.getElementById("knowledge-base-name")?.focus(),
                  );
                }}
              >
                New knowledge base
              </button>
            </>
          )}
        </section>
      )}
    </>
  );
}
