"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ConfirmDialog } from "../ui/dialog";
import { Busy, Chip, EmptyState, LoadError, type Tone } from "../ui/feedback";
import { request, type IngestionRun, type SourceDocument } from "./api";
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

function documentStatus(document: SourceDocument): { label: string; tone?: Tone } {
  if (document.deletedAt) return { label: "Cleanup pending", tone: "red" };
  const run = document.latestRun;
  if (!run) return { label: "Uploaded" };
  if (run.status === "processing") return { label: stageLabels[run.stage], tone: "blue" };
  if (run.status === "failed")
    return { label: run.failureReason === "interrupted" ? "Interrupted" : "Failed", tone: "red" };
  return { label: "Ready", tone: "green" };
}

export function SourcePanel({ path }: { path: string }) {
  const { collection, refresh, updatesPaused } = useCollection<SourceDocument>(
    path,
    path + "/events",
  );
  const [fileName, setFileName] = useState("");
  const [removing, setRemoving] = useState<SourceDocument>();
  const [inspectingId, setInspectingId] = useState("");
  const action = useAction();
  const documents = collection?.items ?? [];
  const available = documents.filter(({ deletedAt }) => !deletedAt);
  const inspected =
    available.find(({ documentVersionId }) => documentVersionId === inspectingId) ?? available[0];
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
      setRemoving(undefined);
      return document.filename + " removed.";
    });
  }

  return (
    <>
      <form className="upload" onSubmit={upload}>
        <div>
          <h2>{fileName || "Add source files"}</h2>
          <p className="muted">TXT, Markdown, or PDF with selectable text, up to 1 MiB per file.</p>
        </div>
        <div className="button-row">
          <label className="button">
            {fileName ? "Change file" : "Choose file"}
            <input
              className="sr-only"
              name="file"
              type="file"
              accept=".txt,.md,.pdf"
              disabled={!!action.pending}
              onChange={(event) => setFileName(event.target.files?.[0]?.name ?? "")}
            />
          </label>
          <button className="button primary" type="submit" disabled={!fileName || !!action.pending}>
            {action.pending === "upload" ? "Uploading…" : "Upload file"}
          </button>
        </div>
      </form>
      {collection?.error && <LoadError message={collection.error} retry={refresh} />}
      {updatesPaused && !collection?.error && (
        <div className="notice amber" role="status">
          <span>Live updates paused.</span>
          <button className="text-button" type="button" onClick={refresh}>
            Refresh files
          </button>
        </div>
      )}
      {!collection && <Busy>Loading source files…</Busy>}
      {collection && !collection.error && documents.length === 0 && (
        <EmptyState title="No source files yet">Upload a file to get started.</EmptyState>
      )}
      {documents.length > 0 && (
        <div className="columns">
          <div className="table-frame wide">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">
                    {documents.length} {documents.length === 1 ? "file" : "files"}
                  </th>
                  <th scope="col">Chunks</th>
                  <th scope="col">Status</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {documents.map((document) => (
                  <SourceRow
                    key={document.documentVersionId}
                    document={document}
                    selected={document === inspected}
                    pending={action.pending}
                    onSelect={() => setInspectingId(document.documentVersionId)}
                    onProcess={() => process(document)}
                    onRemove={() => setRemoving(document)}
                    onCleanup={() => remove(document)}
                  />
                ))}
              </tbody>
            </table>
          </div>
          {inspected && (
            <DocumentInspector key={inspected.documentVersionId} path={path} document={inspected} />
          )}
        </div>
      )}
      {removing && (
        <ConfirmDialog
          title="Remove this file?"
          confirm="Remove file"
          pending={!!action.pending}
          onConfirm={() => remove(removing)}
          onClose={() => setRemoving(undefined)}
        >
          <strong>{removing.filename}</strong> will be removed. Indexes that use it become
          unavailable.
        </ConfirmDialog>
      )}
    </>
  );
}

function SourceRow({
  document,
  selected,
  pending,
  onSelect,
  onProcess,
  onRemove,
  onCleanup,
}: {
  document: SourceDocument;
  selected: boolean;
  pending?: string;
  onSelect: () => void;
  onProcess: () => void;
  onRemove: () => void;
  onCleanup: () => void;
}) {
  const { latestRun } = document;
  const status = documentStatus(document);
  const busy = pending === document.documentVersionId;
  const processing = latestRun?.status === "processing";

  return (
    <tr className={selected ? "selected" : undefined}>
      <th scope="row">
        <button
          className="row-button"
          type="button"
          aria-pressed={selected}
          disabled={!!document.deletedAt}
          onClick={onSelect}
        >
          {document.filename}
          <small>
            {fileSize(document.sizeBytes)}, version {document.version}
          </small>
        </button>
      </th>
      <td>{document.deletedAt ? "—" : (latestRun?.chunkCount ?? "—")}</td>
      <td>
        <span aria-live="polite">
          <Chip tone={status.tone}>{status.label}</Chip>
        </span>
      </td>
      <td>
        <div className="button-row end">
          {document.deletedAt ? (
            <button className="button" type="button" disabled={!!pending} onClick={onCleanup}>
              {busy ? "Cleaning…" : "Retry cleanup"}
            </button>
          ) : (
            <>
              {latestRun?.status !== "ready" && (
                <button
                  className="button"
                  type="button"
                  disabled={processing || !!pending}
                  onClick={onProcess}
                >
                  {busy || processing
                    ? "Processing…"
                    : latestRun?.status === "failed"
                      ? "Retry"
                      : "Process"}
                </button>
              )}
              <button
                className="button danger"
                aria-label={"Remove " + document.filename}
                type="button"
                disabled={!!pending}
                onClick={onRemove}
              >
                Remove
              </button>
            </>
          )}
        </div>
      </td>
    </tr>
  );
}
