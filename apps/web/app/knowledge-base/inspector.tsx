"use client";

import { useEffect, useRef, useState } from "react";
import { request, type IngestionRun, type SourceDocument } from "./api";
import { LoadError } from "./feedback";
import { messageFor } from "./use-api";

type Run = IngestionRun & {
  id: string;
  startedAt: string;
  embeddingModel: string;
  sizeTokens: number;
  overlapTokens: number;
  reused: boolean | null;
};

type Chunk = {
  position: number;
  content: string;
  tokenCount: number;
  startByte: number;
  endByte: number;
};

type ChunkPage = {
  chunks: Chunk[];
  offset: number;
  pageSize: number;
  total: number;
  nextOffset: number | null;
};

const statusLabels = { processing: "Processing", ready: "Ready", failed: "Failed" };
const stageLabels = {
  chunking: "Chunking",
  embedding: "Embedding",
  storing: "Saving vectors",
  complete: "Complete",
};
const failureLabels: Record<string, string> = {
  interrupted: "Ingestion was interrupted.",
  processing_failed: "Ingestion failed.",
};

function useInspection<T>(path: string, revision = "") {
  const [response, setResponse] = useState<{ path: string; value?: T; error?: string }>();
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    request<T>(path, { signal: controller.signal }).then(
      (value) => {
        if (!controller.signal.aborted) setResponse({ path, value });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setResponse({ path, error: messageFor(error) });
      },
    );
    return () => controller.abort();
  }, [path, revision, retry]);

  const current = response?.path === path ? response : undefined;
  return { ...current, loading: !current, refresh: () => setRetry((value) => value + 1) };
}

export function DocumentInspector({
  path,
  document,
  onClose,
}: {
  path: string;
  document: SourceDocument;
  onClose: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [runId, setRunId] = useState("");
  const versionPath = path + "/" + encodeURIComponent(document.documentVersionId);
  const content = useInspection<{ text: string }>(versionPath + "/content");
  const contentLabel =
    document.mediaType === "application/pdf" ? "Extracted text" : "Original text";
  const history = useInspection<{ runs: Run[] }>(
    versionPath + "/ingestion-runs",
    JSON.stringify(document.latestRun),
  );
  const runs = history.value?.runs ?? [];
  const selected =
    runs.find((run) => run.id === runId) ?? runs.find((run) => run.status === "ready") ?? runs[0];

  useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <section
      id="document-inspector"
      className="document-inspector"
      aria-labelledby="inspector-title"
    >
      <header className="inspector-heading">
        <div>
          <h3 id="inspector-title" ref={heading} tabIndex={-1}>
            {document.filename}
          </h3>
          <p>
            Version {document.version} · {document.sizeBytes.toLocaleString()} bytes · Uploaded{" "}
            {new Date(document.createdAt).toLocaleString()}
          </p>
        </div>
        <button type="button" className="button" onClick={onClose}>
          Close inspector
        </button>
      </header>

      <details className="inspector-section" open>
        <summary>{contentLabel}</summary>
        {content.loading && <p role="status">Loading {contentLabel.toLowerCase()}…</p>}
        {content.error && <LoadError message={content.error} retry={content.refresh} />}
        {content.value && <pre className="source-text">{content.value.text}</pre>}
      </details>

      <section className="inspector-section" aria-labelledby="ingestion-heading">
        <h4 id="ingestion-heading">Ingestion runs</h4>
        {history.loading && <p role="status">Loading ingestion runs…</p>}
        {history.error && <LoadError message={history.error} retry={history.refresh} />}
        {history.value && runs.length === 0 && <p>Process this file to inspect its chunks.</p>}
        {selected && (
          <>
            <label htmlFor="inspection-run" className="sr-only">
              Ingestion run
            </label>
            <select
              id="inspection-run"
              value={selected.id}
              onChange={(event) => setRunId(event.target.value)}
            >
              {runs.map((run) => (
                <option key={run.id} value={run.id}>
                  {statusLabels[run.status]} · {run.sizeTokens} tokens · {run.embeddingModel} ·{" "}
                  {new Date(run.startedAt).toLocaleString()}
                </option>
              ))}
            </select>
            <dl className="inspector-metadata">
              <div>
                <dt>Status</dt>
                <dd>{statusLabels[selected.status]}</dd>
              </div>
              <div>
                <dt>Stage</dt>
                <dd>{stageLabels[selected.stage]}</dd>
              </div>
              <div>
                <dt>Chunk size</dt>
                <dd>{selected.sizeTokens} tokens</dd>
              </div>
              <div>
                <dt>Overlap</dt>
                <dd>
                  {selected.overlapTokens} {selected.overlapTokens === 1 ? "token" : "tokens"}
                </dd>
              </div>
              <div>
                <dt>Embedding model</dt>
                <dd>{selected.embeddingModel}</dd>
              </div>
              <div>
                <dt>Chunks</dt>
                <dd>
                  {selected.chunkCount ?? "—"}
                  {selected.reused && " · reused"}
                </dd>
              </div>
            </dl>
            {selected.failureReason && (
              <p>{failureLabels[selected.failureReason] ?? "The run failed."}</p>
            )}
            {selected.status === "ready" && (
              <ChunkInspector
                key={selected.id}
                path={
                  versionPath + "/ingestion-runs/" + encodeURIComponent(selected.id) + "/chunks"
                }
              />
            )}
          </>
        )}
      </section>
    </section>
  );
}

function ChunkInspector({ path }: { path: string }) {
  const [offset, setOffset] = useState(0);
  const [position, setPosition] = useState<number>();
  const page = useInspection<ChunkPage>(path + "?offset=" + offset);
  const chunks = page.value?.chunks ?? [];
  const selected = chunks.find((chunk) => chunk.position === position) ?? chunks[0];
  const overlap = selected && chunks.find((chunk) => chunk.position === selected.position - 1);

  return (
    <section className="inspector-chunks" aria-labelledby="chunks-heading">
      <h5 id="chunks-heading">Chunks</h5>
      {page.loading && <p role="status">Loading chunks…</p>}
      {page.error && <LoadError message={page.error} retry={page.refresh} />}
      {page.value && (
        <>
          <div className="chunk-pagination">
            <span>
              {chunks.length
                ? page.value.offset +
                  1 +
                  "–" +
                  (page.value.offset + chunks.length) +
                  " of " +
                  page.value.total
                : "No chunks on this page"}
            </span>
            <div className="button-row">
              <button
                className="button"
                type="button"
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - (page.value?.pageSize ?? 0)))}
              >
                Previous
              </button>
              <button
                className="button"
                type="button"
                disabled={page.value.nextOffset === null}
                onClick={() => {
                  if (page.value?.nextOffset != null) setOffset(page.value.nextOffset);
                }}
              >
                Next
              </button>
            </div>
          </div>
          {selected && (
            <div className="chunk-browser">
              <ul aria-label="Chunks in document order">
                {chunks.map((chunk) => (
                  <li key={chunk.position}>
                    <button
                      type="button"
                      aria-pressed={selected.position === chunk.position}
                      onClick={() => setPosition(chunk.position)}
                    >
                      <strong>Chunk {chunk.position + 1}</strong>
                      <span>{chunk.content.trim().slice(0, 84) || "Whitespace"}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <div className="chunk-detail">
                <p>
                  <strong>Chunk {selected.position + 1}</strong> · {selected.tokenCount} tokens
                </p>
                <p>
                  Normalized bytes [{selected.startByte}, {selected.endByte})
                </p>
                {overlap && (
                  <p>
                    {Math.max(0, overlap.endByte - selected.startByte)} bytes overlap with the
                    previous chunk
                  </p>
                )}
                <pre className="source-text">{selected.content}</pre>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
