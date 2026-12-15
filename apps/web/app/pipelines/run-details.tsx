"use client";

import { useEffect, useState } from "react";
import { request } from "../knowledge-base/api";
import { LoadError } from "../knowledge-base/feedback";
import { messageFor } from "../knowledge-base/use-api";
import { RankedMatches } from "../retrieval/ranked-matches";
import type { SearchResult } from "../retrieval/types";

type SavedRetrieval = {
  reasonCode: string | null;
  matches: SearchResult["matches"] | null;
};

type ContextSource = {
  sourceId: string;
  filename: string;
  startByte: number;
  endByte: number;
  content: string;
};

type SavedRunDetails = {
  retrieval: SavedRetrieval;
  context: { sources: ContextSource[] | null };
};

export function PipelineRunDetails({ path }: { path: string }) {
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
      <RunRetrieval retrieval={state.retrieval} />
      <RunContext sources={state.context.sources} />
    </>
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

function RunContext({ sources }: { sources: ContextSource[] | null }) {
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
            <li key={sourceId} className="retrieval-card retrieval-match">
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
