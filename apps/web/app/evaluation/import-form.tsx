"use client";

import { useState, type FormEvent } from "react";
import { request, type KnowledgeBase } from "../knowledge-base/api";
import { LoadError } from "../knowledge-base/feedback";
import { messageFor, useAction, useCollection } from "../knowledge-base/use-api";
import { ImportFormatReference } from "./import-format";
import type { DatasetVersion } from "./types";

const maxImportBytes = 100 * 1024;

export function ImportDatasetVersion({
  projectPath,
  versionsPath,
  onCancel,
  onPublished,
}: {
  projectPath: string;
  versionsPath: string;
  onCancel: () => void;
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
    <section className="retrieval-card pipeline-card" aria-labelledby="import-dataset-heading">
      <div className="section-heading">
        <h3 id="import-dataset-heading">Import test cases</h3>
        <button className="button" type="button" onClick={onCancel} disabled={!!action.pending}>
          Cancel
        </button>
      </div>
      <p className="muted">
        Upload a JSON file containing a cases array. A successful import publishes a new dataset
        version.
      </p>
      <form onSubmit={submit}>
        <fieldset className="retrieval-form" disabled={!!action.pending}>
          <label className="retrieval-field">
            JSON file (up to 100 KiB)
            <input
              type="file"
              accept=".json,application/json"
              required
              onChange={(event) => {
                setFile(event.target.files?.[0]);
                setError("");
              }}
            />
          </label>
          {oversized && <p className="danger-text">The file exceeds the 100 KiB import limit.</p>}
          <label className="retrieval-field">
            Knowledge base for filename references (optional)
            <select
              value={knowledgeBaseId}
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
          </label>
          {!collection && (
            <p className="muted" role="status">
              Loading knowledge bases…
            </p>
          )}
          {collection?.error && <LoadError message={collection.error} retry={refresh} />}
          <p className="evaluation-form-hint muted">
            Choose a knowledge base if the file uses filenames and version numbers. Direct
            document-version UUIDs require only a matching project.
          </p>
          {error && (
            <div className="notice error" role="alert">
              {error}
            </div>
          )}
          <button
            className="button primary"
            type="submit"
            disabled={!!action.pending || !file || oversized}
          >
            {action.pending ? "Importing…" : "Import and publish"}
          </button>
        </fieldset>
      </form>
      <ImportFormatReference />
    </section>
  );
}
