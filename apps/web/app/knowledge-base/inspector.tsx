"use client";

import { useEffect, useState } from "react";
import { Facts, PanelHeading, Segments } from "../ui/display";
import { Busy, LoadError } from "../ui/feedback";
import { formatDate, plural } from "../ui/format";
import { request, type IngestionRun, type SourceDocument } from "./api";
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
  interrupted: "Ingestion was interrupted. You can retry this file.",
  processing_failed: "Ingestion failed. Check the API configuration and retry.",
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

export function DocumentInspector({ path, document }: { path: string; document: SourceDocument }) {
  const [view, setView] = useState<"runs" | "text">("runs");
  const versionPath = path + "/" + encodeURIComponent(document.documentVersionId);
  const contentLabel =
    document.mediaType === "application/pdf" ? "Extracted text" : "Original text";

  return (
    <section className="panel sticky" aria-label="File details">
      <PanelHeading title={document.filename}>
        Version {document.version}, {document.sizeBytes.toLocaleString("en")} bytes, uploaded{" "}
        {formatDate(document.createdAt)}
      </PanelHeading>
      <div className="stack">
        <Segments
          label="File view"
          choices={[
            { id: "runs", label: "Runs and chunks" },
            { id: "text", label: contentLabel },
          ]}
          value={view}
          onChange={setView}
        />
        {view === "text" ? (
          <DocumentText path={versionPath + "/content"} label={contentLabel} />
        ) : (
          <IngestionRuns path={versionPath} revision={JSON.stringify(document.latestRun)} />
        )}
      </div>
    </section>
  );
}

function DocumentText({ path, label }: { path: string; label: string }) {
  const content = useInspection<{ text: string }>(path);
  if (content.loading) return <Busy>Loading {label.toLowerCase()}…</Busy>;
  if (content.error) return <LoadError message={content.error} retry={content.refresh} />;
  return (
    <pre className="source-text scroll" tabIndex={0}>
      {content.value?.text}
    </pre>
  );
}

function IngestionRuns({ path, revision }: { path: string; revision: string }) {
  const [runId, setRunId] = useState("");
  const history = useInspection<{ runs: Run[] }>(path + "/ingestion-runs", revision);
  const runs = history.value?.runs ?? [];
  const selected =
    runs.find((run) => run.id === runId) ?? runs.find((run) => run.status === "ready") ?? runs[0];

  if (history.loading) return <Busy>Loading ingestion runs…</Busy>;
  if (history.error) return <LoadError message={history.error} retry={history.refresh} />;
  if (!selected) return <p className="notice">Process this file to inspect its chunks.</p>;

  return (
    <>
      <label className="field">
        <span>Ingestion run</span>
        <select value={selected.id} onChange={(event) => setRunId(event.target.value)}>
          {runs.map((run) => (
            <option key={run.id} value={run.id}>
              {statusLabels[run.status]}, {run.sizeTokens} tokens, {run.embeddingModel},{" "}
              {formatDate(run.startedAt)}
            </option>
          ))}
        </select>
      </label>
      <Facts
        items={[
          ["Status", statusLabels[selected.status]],
          ["Stage", stageLabels[selected.stage]],
          ["Chunk size", plural(selected.sizeTokens, "token")],
          ["Overlap", plural(selected.overlapTokens, "token")],
          ["Embedding model", selected.embeddingModel],
          ["Chunks", (selected.chunkCount ?? "—") + (selected.reused ? ", reused" : "")],
        ]}
      />
      {selected.failureReason && (
        <p className="notice red">{failureLabels[selected.failureReason] ?? "The run failed."}</p>
      )}
      {selected.status === "ready" && (
        <ChunkInspector
          key={selected.id}
          path={path + "/ingestion-runs/" + encodeURIComponent(selected.id) + "/chunks"}
        />
      )}
    </>
  );
}

function ChunkInspector({ path }: { path: string }) {
  const [offset, setOffset] = useState(0);
  const [position, setPosition] = useState<number>();
  const page = useInspection<ChunkPage>(path + "?offset=" + offset);

  if (page.loading) return <Busy>Loading chunks…</Busy>;
  if (page.error) return <LoadError message={page.error} retry={page.refresh} />;
  if (!page.value) return null;

  const { chunks, nextOffset, pageSize, total } = page.value;
  const selected = chunks.find((chunk) => chunk.position === position) ?? chunks[0];

  return (
    <>
      <div className="split-row muted">
        <span>
          {chunks.length
            ? `Chunks ${page.value.offset + 1}–${page.value.offset + chunks.length} of ${total}`
            : "No chunks on this page"}
        </span>
        <div className="button-row">
          <button
            className="button"
            type="button"
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - pageSize))}
          >
            Previous
          </button>
          <button
            className="button"
            type="button"
            disabled={nextOffset === null}
            onClick={() => {
              if (nextOffset !== null) setOffset(nextOffset);
            }}
          >
            Next
          </button>
        </div>
      </div>
      <ul className="stack tight" aria-label="Chunks in document order">
        {chunks.map((chunk) => (
          <li key={chunk.position}>
            <ChunkItem
              chunk={chunk}
              previous={chunks.find(({ position }) => position === chunk.position - 1)}
              selected={chunk === selected}
              onSelect={() => setPosition(chunk.position)}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

function ChunkItem({
  chunk,
  previous,
  selected,
  onSelect,
}: {
  chunk: Chunk;
  previous?: Chunk;
  selected: boolean;
  onSelect: () => void;
}) {
  const heading = (
    <span className="split-row">
      <strong>Chunk {chunk.position + 1}</strong>
      <span className="muted small">{plural(chunk.tokenCount, "token")}</span>
    </span>
  );

  if (!selected) {
    return (
      <button className="chunk" type="button" aria-expanded={false} onClick={onSelect}>
        {heading}
        <span className="chunk-preview">
          {chunk.content.trim().slice(0, 84) || "Whitespace"}
          {chunk.content.trim().length > 84 && "…"}
        </span>
      </button>
    );
  }

  return (
    <div className="chunk selected">
      {heading}
      <pre className="passage-text">{chunk.content}</pre>
      <p className="passage-meta">
        Normalized bytes [{chunk.startByte}, {chunk.endByte})
        {previous &&
          `, ${Math.max(0, previous.endByte - chunk.startByte)} bytes overlap with the previous chunk`}
      </p>
    </div>
  );
}
