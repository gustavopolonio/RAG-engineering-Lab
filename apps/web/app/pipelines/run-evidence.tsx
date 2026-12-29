import type { SearchResult } from "../retrieval/types";
import type { Citation } from "./types";

export type StageStatus =
  "pending" | "running" | "completed" | "failed" | "skipped" | "unavailable";

export type SavedRetrieval = {
  status: StageStatus;
  reasonCode: string | null;
  settings: { metric: "cosine"; topK: number; minSimilarity?: number } | null;
  matchCount: number | null;
  matches: SearchResult["matches"] | null;
};

export type ContextSource = Citation & { content: string };

export type SavedGeneration = {
  status: StageStatus;
  reasonCode: string | null;
  result: {
    status: "answered" | "insufficient_evidence";
    answer: string;
    citations: Citation[];
    telemetry?: {
      inputTokens?: number;
      outputTokens?: number;
      latencyMs?: number;
      estimatedCost?: { amount: number; currency: string };
    };
  } | null;
};

export type SavedRunDetails = {
  indexVersionId: string;
  durationMs: number | null;
  retrieval: SavedRetrieval;
  context: { status: StageStatus; reasonCode: string | null; sources: ContextSource[] | null };
  generation: SavedGeneration;
};

export const indexUnavailable = "INDEX_VERSION_UNAVAILABLE";

export function isEmptyContext({ status, reasonCode }: SavedGeneration) {
  return status === "skipped" && reasonCode === "EMPTY_CONTEXT";
}

export function isInsufficient(generation: SavedGeneration) {
  return isEmptyContext(generation) || generation.result?.status === "insufficient_evidence";
}

export function RunAnswer({
  generation,
  sources,
  onCite,
}: {
  generation: SavedGeneration;
  sources: ContextSource[] | null;
  onCite: (sourceId: string) => void;
}) {
  const { result } = generation;
  if (!result) {
    return (
      <p className="muted">
        {isEmptyContext(generation)
          ? "There were no context passages to support an answer."
          : generation.reasonCode === indexUnavailable
            ? "A source was deleted from this run’s index. The saved answer is unavailable."
            : "A saved answer is unavailable for this run."}
      </p>
    );
  }

  const chunks = new Map(sources?.map(({ sourceId, chunkId }) => [sourceId, chunkId]));
  return (
    <>
      <p className="answer">{result.answer}</p>
      {result.citations.length > 0 && (
        <div className="stack tight">
          <h3 className="hint">Citations. Select one to see the passage the model read.</h3>
          <ul className="button-row">
            {result.citations.map(({ sourceId, filename, chunkId }) => (
              <li key={sourceId}>
                <button
                  className="citation"
                  type="button"
                  disabled={chunks.get(sourceId) !== chunkId}
                  onClick={() => onCite(sourceId)}
                >
                  <strong>{sourceId}</strong> {filename}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

export function contextSourceId(runId: string, sourceId: string) {
  return `run-${runId}-source-${sourceId}`;
}

export function showContextSource(runId: string, sourceId: string) {
  const element = document.getElementById(contextSourceId(runId, sourceId));
  element?.focus({ preventScroll: true });
  element?.scrollIntoView({ block: "nearest" });
}

export function RunContext({
  sources,
  citations = [],
  selectedId,
  runId,
}: {
  sources: ContextSource[] | null;
  citations?: Citation[];
  selectedId?: string;
  runId: string;
}) {
  if (sources === null) {
    return <p className="notice">Saved model context is unavailable for this run.</p>;
  }
  if (sources.length === 0) return <p className="notice">No passages were sent to the model.</p>;
  return (
    <ol className="passages">
      {sources.map(({ sourceId, filename, startByte, endByte, content }) => (
        <li
          key={sourceId}
          id={contextSourceId(runId, sourceId)}
          className={sourceId === selectedId ? "passage selected" : "passage"}
          tabIndex={-1}
        >
          <div className="passage-heading">
            <span className="text-link">{sourceId}</span>
            <span className="name">{filename}</span>
          </div>
          <pre className="passage-text">{content}</pre>
          <p className="passage-meta">
            Bytes [{startByte}, {endByte}).{" "}
            {citations.some((citation) => citation.sourceId === sourceId)
              ? "Cited in the answer."
              : "Read by the model, not cited."}
          </p>
        </li>
      ))}
    </ol>
  );
}
