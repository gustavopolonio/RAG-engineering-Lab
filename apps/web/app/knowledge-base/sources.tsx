"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { request, type IngestionRun, type SourceDocument } from "./api";
import { Feedback, LoadError } from "./feedback";
import { DocumentInspector } from "./inspector";
import { useAction, useCollection } from "./use-api";

const stageLabels = {
  chunking: "Chunking",
  embedding: "Embedding",
  storing: "Saving vectors",
  complete: "Ready",
};

function fileSize(bytes: number) {
  return bytes < 1024
    ? bytes + " B"
    : (bytes / 1024).toLocaleString("en", { maximumFractionDigits: 1 }) + " KB";
}

function statusLabel(document: SourceDocument) {
  if (document.deletedAt) return "Cleanup pending";
  const run = document.latestRun;
  if (!run) return "Uploaded";
  if (run.status === "processing") return stageLabels[run.stage];
  if (run.status === "failed")
    return run.failureReason === "interrupted" ? "Interrupted" : "Failed";
  return "Ready";
}

export function SourcePanel({ path }: { path: string }) {
  const { collection, refresh, updatesPaused } = useCollection<SourceDocument>(
    path,
    path + "/events",
  );
  const [fileName, setFileName] = useState("");
  const [confirming, setConfirming] = useState("");
  const [inspectingId, setInspectingId] = useState("");
  const inspectButton = useRef<HTMLButtonElement>(null);
  const action = useAction();
  const documents = collection?.items ?? [];
  const inspected = documents.find(
    (document) => document.documentVersionId === inspectingId && !document.deletedAt,
  );
  const nextDeadline = documents.reduce((earliest, { latestRun }) => {
    if (latestRun?.status !== "processing") return earliest;
    return Math.min(earliest, Date.parse(latestRun.deadlineAt));
  }, Infinity);

  useEffect(() => {
    if (!Number.isFinite(nextDeadline)) return;
    // An interrupted run can expire without emitting a change after the API restarts.
    const timer = setTimeout(refresh, Math.max(0, nextDeadline - Date.now()) + 100);
    return () => clearTimeout(timer);
  }, [nextDeadline, refresh]);

  function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = new FormData(form);
    const file = body.get("file");
    if (!(file instanceof File) || !file.name) return;
    void action.run("upload", async () => {
      const saved = await request<{ duplicate: boolean; filename: string }>(path, {
        method: "POST",
        body,
      });
      form.reset();
      setFileName("");
      return saved.duplicate
        ? saved.filename + " is already in this knowledge base."
        : saved.filename + " uploaded.";
    });
  }

  function process(document: SourceDocument) {
    void action.run(document.documentVersionId, async () => {
      const run = await request<IngestionRun>(
        path + "/" + encodeURIComponent(document.documentVersionId) + "/ingestion-runs",
        { method: "POST" },
      );
      if (run.status === "failed") {
        throw new Error(
          run.failureReason === "interrupted"
            ? "Ingestion was interrupted. You can retry this file."
            : "Ingestion failed. Check the API configuration and retry.",
        );
      }
      return document.filename + " is ready.";
    });
  }

  function remove(document: SourceDocument) {
    void action.run(document.documentVersionId, async () => {
      const versionUrl =
        path +
        "/" +
        encodeURIComponent(document.documentId) +
        "/versions/" +
        encodeURIComponent(document.documentVersionId);
      await request<void>(versionUrl, { method: "DELETE" });
      setConfirming("");
      return document.filename + " removed.";
    });
  }

  return (
    <div className="sources">
      <form className="upload-panel" onSubmit={upload}>
        <span className="file-icon" aria-hidden="true" />
        <div className="upload-details">
          <h3>Add source files</h3>
          <p>TXT, Markdown, or PDF with selectable text, up to 1 MiB per file.</p>
          <label htmlFor="source-file" className="sr-only">
            Source file
          </label>
          <input
            id="source-file"
            name="file"
            type="file"
            accept=".txt,.md,.pdf"
            required
            disabled={!!action.pending}
            onChange={(event) => setFileName(event.target.files?.[0]?.name ?? "")}
          />
        </div>
        <button className="button primary" type="submit" disabled={!fileName || !!action.pending}>
          {action.pending === "upload" ? "Uploading…" : "Upload file"}
        </button>
      </form>
      <Feedback feedback={action.feedback} />
      <div className="sources-heading">
        <h3>Source files</h3>
        {collection && !collection.error && (
          <span>
            {documents.length} {documents.length === 1 ? "file" : "files"}
          </span>
        )}
      </div>
      {collection?.error && <LoadError message={collection.error} retry={refresh} />}
      {updatesPaused && !collection?.error && (
        <p className="notice" role="status">
          Live updates paused.{" "}
          <button className="text-button" type="button" onClick={refresh}>
            Refresh files
          </button>
        </p>
      )}
      {!collection && (
        <p className="muted" role="status">
          Loading source files…
        </p>
      )}
      {collection && !collection.error && documents.length === 0 && (
        <div className="source-empty">
          <p>No source files yet</p>
          <span>Upload a file to get started.</span>
        </div>
      )}
      {documents.length > 0 && (
        <ul className="source-list">
          {documents.map((document) => {
            const id = document.documentVersionId;
            const busy = action.pending === id;
            const ready = document.latestRun?.status === "ready";
            const processing = document.latestRun?.status === "processing";
            const status = statusLabel(document);
            return (
              <li key={id} className="source-row">
                <div className="source-name">
                  <span className="file-icon small" aria-hidden="true" />
                  <div>
                    <p title={document.filename}>{document.filename}</p>
                    <small>
                      {fileSize(document.sizeBytes)} · Version {document.version}
                      {ready && document.latestRun?.chunkCount != null
                        ? " · " +
                          document.latestRun.chunkCount +
                          (document.latestRun.chunkCount === 1 ? " chunk" : " chunks")
                        : ""}
                    </small>
                  </div>
                </div>
                <span
                  className={
                    "status " +
                    (document.deletedAt ? "failed" : (document.latestRun?.status ?? "uploaded"))
                  }
                >
                  {status}
                </span>
                <div className="source-actions">
                  {document.deletedAt ? (
                    <button
                      className="button"
                      type="button"
                      disabled={!!action.pending}
                      onClick={() => remove(document)}
                    >
                      {busy ? "Cleaning…" : "Retry cleanup"}
                    </button>
                  ) : confirming === id ? (
                    <>
                      <button
                        className="text-button"
                        type="button"
                        disabled={!!action.pending}
                        onClick={() => setConfirming("")}
                      >
                        Cancel
                      </button>
                      <button
                        className="button danger-fill"
                        type="button"
                        disabled={!!action.pending}
                        onClick={() => remove(document)}
                      >
                        {busy ? "Deleting…" : "Confirm removal"}
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        className="button"
                        type="button"
                        aria-label={"Inspect " + document.filename}
                        aria-expanded={inspectingId === id}
                        onClick={(event) => {
                          inspectButton.current = event.currentTarget;
                          setInspectingId(id);
                        }}
                      >
                        Inspect
                      </button>
                      {!ready && (
                        <button
                          className="button"
                          type="button"
                          disabled={processing || !!action.pending}
                          onClick={() => process(document)}
                        >
                          {busy || processing
                            ? "Processing…"
                            : document.latestRun?.status === "failed"
                              ? "Retry"
                              : "Process"}
                        </button>
                      )}
                      <button
                        className="text-button danger-text"
                        aria-label={"Remove " + document.filename}
                        type="button"
                        disabled={!!action.pending}
                        onClick={() => setConfirming(id)}
                      >
                        Remove
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {inspected && (
        <DocumentInspector
          key={inspected.documentVersionId}
          path={path}
          document={inspected}
          onClose={() => {
            setInspectingId("");
            inspectButton.current?.focus();
          }}
        />
      )}
    </div>
  );
}
