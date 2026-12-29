"use client";

import Link from "next/link";
import { useState } from "react";
import { jsonRequest, projectsPath, request, type Project } from "../knowledge-base/api";
import { useAction, useCollection } from "../knowledge-base/use-api";
import { Page } from "../shell/page-frame";
import { useProjects } from "../shell/project-context";
import { ConfirmDialog, NameDialog } from "../ui/dialog";
import { Busy, EmptyState, LoadError } from "../ui/feedback";

type Editor = { type: "create" } | { type: "rename" | "delete"; project: Project };

export default function ProjectsPage() {
  const { projects, loading, error, refresh } = useProjects();
  const [editor, setEditor] = useState<Editor>();
  const action = useAction();

  function save(name: string) {
    void action.run("save", async () => {
      const renaming = editor?.type === "rename";
      await request<Project>(
        renaming ? projectsPath + "/" + encodeURIComponent(editor.project.id) : projectsPath,
        jsonRequest(renaming ? "PATCH" : "POST", { name }),
      );
      setEditor(undefined);
      refresh();
      return renaming ? "Project renamed." : "Project created.";
    });
  }

  function remove(project: Project) {
    void action.run("delete", async () => {
      await request<void>(projectsPath + "/" + encodeURIComponent(project.id), {
        method: "DELETE",
      });
      setEditor(undefined);
      refresh();
      return "Project deleted.";
    });
  }

  return (
    <Page
      section="Projects"
      title="Projects"
      description="A project groups the knowledge bases, pipelines and evaluations for one assistant."
      actions={
        <button
          className="button primary"
          type="button"
          onClick={() => setEditor({ type: "create" })}
        >
          New project
        </button>
      }
    >
      {loading && <Busy>Loading projects…</Busy>}
      {error && <LoadError message={error} retry={refresh} />}
      {!loading && !error && projects.length === 0 && (
        <EmptyState
          title="Create your first project"
          action={
            <button
              className="button primary"
              type="button"
              onClick={() => setEditor({ type: "create" })}
            >
              Create project
            </button>
          }
        >
          A project groups the knowledge bases and documents for your experiments.
        </EmptyState>
      )}
      {projects.length > 0 && (
        <div className="table-frame">
          <table className="data-table roomy">
            <thead>
              <tr>
                <th scope="col">Project</th>
                <th scope="col">Knowledge bases</th>
                <th scope="col">Pipelines</th>
                <th scope="col">Datasets</th>
                <th scope="col">Experiments</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {projects.map((project) => (
                <tr key={project.id}>
                  <th scope="row">
                    <Link className="text-link" href={`/projects/${project.id}/knowledge-bases`}>
                      {project.name}
                    </Link>
                  </th>
                  {["knowledge-bases", "pipelines", "evaluation-datasets", "experiments"].map(
                    (resource) => (
                      <td key={resource}>
                        <ResourceCount path={`${projectsPath}/${project.id}/${resource}`} />
                      </td>
                    ),
                  )}
                  <td>
                    <div className="button-row end">
                      <button
                        className="button"
                        type="button"
                        aria-label={"Rename " + project.name}
                        onClick={() => setEditor({ type: "rename", project })}
                      >
                        Rename
                      </button>
                      <button
                        className="button danger"
                        type="button"
                        aria-label={"Delete " + project.name}
                        onClick={() => setEditor({ type: "delete", project })}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(editor?.type === "create" || editor?.type === "rename") && (
        <NameDialog
          title={editor.type === "create" ? "New project" : "Rename project"}
          label="Project name"
          submit={editor.type === "create" ? "Create project" : "Save name"}
          value={editor.type === "rename" ? editor.project.name : undefined}
          placeholder="Support assistant"
          pending={!!action.pending}
          onSave={save}
          onClose={() => setEditor(undefined)}
        />
      )}
      {editor?.type === "delete" && (
        <ConfirmDialog
          title="Delete this project?"
          confirm="Delete project"
          pending={!!action.pending}
          onConfirm={() => remove(editor.project)}
          onClose={() => setEditor(undefined)}
        >
          <strong>{editor.project.name}</strong> and everything in it will be deleted. You can’t
          undo this. Projects that contain uploaded files can’t be deleted yet.
        </ConfirmDialog>
      )}
    </Page>
  );
}

function ResourceCount({ path }: { path: string }) {
  const { collection } = useCollection<{ id: string }>(path);
  if (!collection) return "…";
  return collection.error ? "Unavailable" : collection.items.length;
}
