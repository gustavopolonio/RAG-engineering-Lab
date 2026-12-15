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

export function PipelineRunRetrieval({ path }: { path: string }) {
  const [state, setState] = useState<{ retrieval: SavedRetrieval } | { error: string }>();
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void request<{ retrieval: SavedRetrieval }>(path, { signal: controller.signal }).then(
      (result) => {
        if (!controller.signal.aborted) setState(result);
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setState({ error: messageFor(error) });
      },
    );
    return () => controller.abort();
  }, [path, revision]);

  const retrieval = state && "retrieval" in state ? state.retrieval : undefined;
  return (
    <section
      className="retrieval-card pipeline-card retrieval-results"
      aria-labelledby="run-retrieval-heading"
    >
      <h4 id="run-retrieval-heading">Retrieved chunks</h4>
      {!state && (
        <p className="muted" role="status">
          Loading saved retrieval results…
        </p>
      )}
      {state && "error" in state && (
        <LoadError
          message={state.error}
          retry={() => {
            setState(undefined);
            setRevision((value) => value + 1);
          }}
        />
      )}
      {retrieval?.matches === null && (
        <p className="muted">
          {retrieval.reasonCode === "INDEX_VERSION_UNAVAILABLE"
            ? "A source was deleted from this run’s index. The saved retrieval results are unavailable."
            : "Saved retrieval results are unavailable for this run."}
        </p>
      )}
      {retrieval?.matches?.length === 0 && <p className="muted">No chunks matched this run.</p>}
      {!!retrieval?.matches?.length && <RankedMatches matches={retrieval.matches} />}
    </section>
  );
}
