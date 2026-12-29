"use client";

import { useState } from "react";
import { Page } from "../shell/page-frame";
import { useProject } from "../shell/project-context";
import { useSelection } from "../shell/use-selection";
import { ConfirmDialog, NameDialog } from "../ui/dialog";
import { Busy, EmptyState, LoadError } from "../ui/feedback";
import { jsonRequest, request, type KnowledgeBase } from "./api";
import { SourcePanel } from "./sources";
import { useAction, useCollection } from "./use-api";

export function KnowledgeBasePage() {
  const { project, apiPath } = useProject();
  const basePath = apiPath + "/knowledge-bases";
  const { collection, refresh } = useCollection<KnowledgeBase>(basePath);
  const { selection, select } = useSelection();
  const [created, setCreated] = useState<KnowledgeBase>();
  const [editor, setEditor] = useState<"create" | "rename" | "delete">();
  const action = useAction();
  const loaded = collection?.items ?? [];
  const knowledgeBases =
    created && !loaded.some(({ id }) => id === created.id) ? [created, ...loaded] : loaded;
  const selected = knowledgeBases.find(({ id }) => id === selection("kb")) ?? knowledgeBases[0];
  const selectedPath = selected ? basePath + "/" + encodeURIComponent(selected.id) : "";

  function save(name: string) {
    void action.run("save", async () => {
      const renaming = editor === "rename" && selected;
      const saved = await request<KnowledgeBase>(
        renaming ? selectedPath : basePath,
        jsonRequest(renaming ? "PATCH" : "POST", { name }),
      );
      if (!renaming) setCreated(saved);
      select({ kb: saved.id });
      setEditor(undefined);
      refresh();
      return renaming ? "Knowledge base renamed." : "Knowledge base created.";
    });
  }

  function remove() {
    void action.run("delete", async () => {
      await request<void>(selectedPath, { method: "DELETE" });
      setCreated(undefined);
      select({ kb: "" });
      setEditor(undefined);
      refresh();
      return "Knowledge base deleted.";
    });
  }

  return (
    <Page
      section="Knowledge bases"
      title={selected?.name ?? "Knowledge bases"}
      description="Manage the source files your pipelines can use."
      actions={
        <>
          {selected && (
            <>
              <select
                className="picker"
                aria-label="Knowledge base"
                value={selected.id}
                disabled={!!action.pending}
                onChange={(event) => select({ kb: event.target.value })}
              >
                {knowledgeBases.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
              <button className="button" type="button" onClick={() => setEditor("rename")}>
                Rename
              </button>
              <button className="button danger" type="button" onClick={() => setEditor("delete")}>
                Delete
              </button>
            </>
          )}
          <button className="button primary" type="button" onClick={() => setEditor("create")}>
            New knowledge base
          </button>
        </>
      }
    >
      {!collection && <Busy>Loading knowledge bases…</Busy>}
      {collection?.error && <LoadError message={collection.error} retry={refresh} />}
      {collection && !collection.error && !selected && (
        <EmptyState
          title="Create a knowledge base"
          action={
            <button className="button primary" type="button" onClick={() => setEditor("create")}>
              New knowledge base
            </button>
          }
        >
          Add a knowledge base to {project.name} to start uploading source files.
        </EmptyState>
      )}
      {selected && <SourcePanel key={selected.id} path={selectedPath + "/documents"} />}
      {(editor === "create" || (editor === "rename" && selected)) && (
        <NameDialog
          title={editor === "create" ? "New knowledge base" : "Rename knowledge base"}
          description={
            editor === "create"
              ? "A knowledge base holds the source files your pipelines search."
              : undefined
          }
          label="Name"
          submit={editor === "create" ? "Create knowledge base" : "Save name"}
          value={editor === "rename" ? selected?.name : undefined}
          placeholder="Store policies"
          pending={!!action.pending}
          onSave={save}
          onClose={() => setEditor(undefined)}
        />
      )}
      {editor === "delete" && selected && (
        <ConfirmDialog
          title="Delete this knowledge base?"
          confirm="Delete knowledge base"
          pending={!!action.pending}
          onConfirm={remove}
          onClose={() => setEditor(undefined)}
        >
          <strong>{selected.name}</strong> will be deleted. You can’t undo this. Knowledge bases
          that contain uploaded files can’t be deleted yet.
        </ConfirmDialog>
      )}
    </Page>
  );
}
