"use client";

import { useEffect, useState } from "react";
import { request } from "../knowledge-base/api";
import { LoadError } from "../knowledge-base/feedback";
import { messageFor } from "../knowledge-base/use-api";
import { RankedMatches } from "../retrieval/ranked-matches";
import type { SearchResult } from "../retrieval/types";
import { RunMetrics, type GenerationMetrics } from "./run-metrics";

type SavedRetrieval = {
  reasonCode: string | null;
  matches: SearchResult["matches"] | null;
};

type Citation = {
  sourceId: string;
  chunkId: string;
  filename: string;
  startByte: number;
  endByte: number;
};

type ContextSource = Citation & { content: string };
type SavedGeneration = {
  status: "pending" | "running" | "completed" | "failed" | "skipped" | "unavailable";
  reasonCode: string | null;
  result: {
    status: "answered" | "insufficient_evidence";
    answer: string;
    citations: Citation[];
    telemetry?: GenerationMetrics;
  } | null;
};

type SavedRunDetails = {
  durationMs: number | null;
  retrieval: SavedRetrieval;
  context: { sources: ContextSource[] | null };
  generation: SavedGeneration;
};

export function PipelineRunDetails({
  path,
  runId,
  versionNumber,
  query,
}: {
  path: string;
  runId: string;
  versionNumber: number;
  query: string;
}) {
  const [state, setState] = useState<SavedRunDetails | { error: string }>();
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void request<SavedRunDetails>(path, { signal: controller.signal }).then(
      (result) => {
        if (!controller.signal.aborted) setState(result);
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setState({ error: messageFor(error) });
      },
    );
    return () => controller.abort();
  }, [path, revision]);

  if (!state) {
    return (
      <p className="muted" role="status">
        Loading saved run details…
      </p>
    );
  }
  if ("error" in state) {
    return (
      <LoadError
        message={state.error}
        retry={() => {
          setState(undefined);
          setRevision((value) => value + 1);
        }}
      />
    );
  }

  return (
    <>
      <RunAnswer
        generation={state.generation}
        sources={state.context.sources}
        runId={runId}
        versionNumber={versionNumber}
        query={query}
      />
      <RunMetrics
        durationMs={state.durationMs}
        generationStatus={state.generation.status}
        telemetry={state.generation.result?.telemetry}
      />
      <RunRetrieval retrieval={state.retrieval} />
      <RunContext sources={state.context.sources} runId={runId} />
    </>
  );
}

function contextAnchor(runId: string, sourceId: string) {
  return `run-${runId}-source-${sourceId}`;
}

function RunAnswer({
  generation,
  sources,
  runId,
  versionNumber,
  query,
}: {
  generation: SavedGeneration;
  sources: ContextSource[] | null;
  runId: string;
  versionNumber: number;
  query: string;
}) {
  const { result } = generation;
  const skipped = generation.status === "skipped" && generation.reasonCode === "EMPTY_CONTEXT";
  const insufficient = skipped || result?.status === "insufficient_evidence";
  const bySourceId = new Map(sources?.map(({ sourceId, chunkId }) => [sourceId, chunkId]));

  return (
    <section className="retrieval-card pipeline-card" aria-labelledby="pipeline-answer-heading">
      <h3 id="pipeline-answer-heading">{insufficient ? "Insufficient evidence" : "Answer"}</h3>
      <p className="muted">
        Version {versionNumber} · {query}
      </p>
      {result && <p className="playground-answer">{result.answer}</p>}
      {skipped && <p className="muted">There were no context passages to support an answer.</p>}
      {!result && !skipped && (
        <p className="muted">
          {generation.reasonCode === "INDEX_VERSION_UNAVAILABLE"
            ? "A source was deleted from this run’s index. The saved answer is unavailable."
            : "A saved answer is unavailable for this run."}
        </p>
      )}
      {!!result?.citations.length && (
        <div>
          <h4 className="run-citations-heading">Citations</h4>
          <ul className="run-citations">
            {result.citations.map(({ sourceId, filename, chunkId }) => {
              const label = `${sourceId} · ${filename}`;
              return (
                <li key={sourceId}>
                  {bySourceId.get(sourceId) === chunkId ? (
                    <a href={`#${contextAnchor(runId, sourceId)}`}>{label}</a>
                  ) : (
                    label
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <p className="muted">
        Run ID <code>{runId}</code>
      </p>
    </section>
  );
}

function RunRetrieval({ retrieval }: { retrieval: SavedRetrieval }) {
  return (
    <section
      className="retrieval-card pipeline-card retrieval-results"
      aria-labelledby="run-retrieval-heading"
    >
      <h4 id="run-retrieval-heading">Retrieved chunks</h4>
      {retrieval.matches === null && (
        <p className="muted">
          {retrieval.reasonCode === "INDEX_VERSION_UNAVAILABLE"
            ? "A source was deleted from this run’s index. The saved retrieval results are unavailable."
            : "Saved retrieval results are unavailable for this run."}
        </p>
      )}
      {retrieval.matches?.length === 0 && <p className="muted">No chunks matched this run.</p>}
      {!!retrieval.matches?.length && <RankedMatches matches={retrieval.matches} />}
    </section>
  );
}

function RunContext({ sources, runId }: { sources: ContextSource[] | null; runId: string }) {
  return (
    <section
      className="retrieval-card pipeline-card retrieval-results"
      aria-labelledby="run-context-heading"
    >
      <h4 id="run-context-heading">Model context</h4>
      {sources === null && (
        <p className="muted">Saved model context is unavailable for this run.</p>
      )}
      {sources?.length === 0 && <p className="muted">No passages were sent to the model.</p>}
      {!!sources?.length && (
        <ol>
          {sources.map(({ sourceId, filename, startByte, endByte, content }) => (
            <li
              key={sourceId}
              id={contextAnchor(runId, sourceId)}
              className="retrieval-card retrieval-match run-context-source"
              tabIndex={-1}
            >
              <div className="retrieval-match-heading">
                <h5>
                  {sourceId} · {filename}
                </h5>
                <span className="muted">
                  Bytes [{startByte}, {endByte})
                </span>
              </div>
              <pre className="source-text">{content}</pre>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
