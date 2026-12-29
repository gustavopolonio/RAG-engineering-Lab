"use client";

import { useState, type FormEvent } from "react";
import { request, type KnowledgeBase } from "../knowledge-base/api";
import { messageFor, useAction, useCollection } from "../knowledge-base/use-api";
import { Dialog } from "../ui/dialog";
import { Busy, LoadError } from "../ui/feedback";
import { ImportFormatReference } from "./import-format";
import type { DatasetVersion } from "./types";

const maxImportBytes = 100 * 1024;

export function ImportDatasetVersion({
  projectPath,
  versionsPath,
  onClose,
  onPublished,
}: {
  projectPath: string;
  versionsPath: string;
  onClose: () => void;
  onPublished: (version: DatasetVersion) => void;
}) {
  const { collection, refresh } = useCollection<KnowledgeBase>(projectPath + "/knowledge-bases");
  const [file, setFile] = useState<File>();
  const [knowledgeBaseId, setKnowledgeBaseId] = useState("");
  const [error, setError] = useState("");
  const action = useAction();
  const oversized = file !== undefined && file.size > maxImportBytes;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || oversized) return;
    setError("");
    void action.run("import", async () => {
      try {
        const search = knowledgeBaseId
          ? "?" + new URLSearchParams({ knowledgeBaseId }).toString()
          : "";
        const version = await request<DatasetVersion>(versionsPath + "/import" + search, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: file,
        });
        onPublished(version);
        return `Dataset version ${version.version} imported.`;
      } catch (failure) {
        setError(messageFor(failure));
        throw failure;
      }
    });
  }

  return (
    <Dialog
      title="Import test cases"
      description="A successful import publishes a new dataset version."
      size="large"
      locked={!!action.pending}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <button className="button" type="button" disabled={!!action.pending} onClick={onClose}>
            Cancel
          </button>
          <button
            className="button primary"
            type="submit"
            disabled={!!action.pending || !file || oversized}
          >
            {action.pending ? "Importing…" : "Import and publish"}
          </button>
        </>
      }
    >
      <div className="stack">
        <label className="field">
          <span>JSON file, up to 100 KiB</span>
          <input
            type="file"
            accept=".json,application/json"
            data-autofocus
            disabled={!!action.pending}
            onChange={(event) => {
              setFile(event.target.files?.[0]);
              setError("");
            }}
          />
        </label>
        {oversized && (
          <p className="notice red" role="alert">
            The file exceeds the 100 KiB import limit.
          </p>
        )}
        <label className="field">
          <span>Knowledge base for filename references (optional)</span>
          <select
            value={knowledgeBaseId}
            disabled={!!action.pending}
            onChange={(event) => {
              setKnowledgeBaseId(event.target.value);
              setError("");
            }}
          >
            <option value="">No filename resolution</option>
            {collection?.items.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <small>
            Choose one if the file names documents by filename and version. Document-version UUIDs
            only need to be in this project.
          </small>
        </label>
        {!collection && <Busy>Loading knowledge bases…</Busy>}
        {collection?.error && <LoadError message={collection.error} retry={refresh} />}
        {error && (
          <p className="notice red" role="alert">
            {error}
          </p>
        )}
        <ImportFormatReference />
      </div>
    </Dialog>
  );
}
