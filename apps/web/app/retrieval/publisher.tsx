"use client";

import type { FormEvent } from "react";
import { jsonRequest, request } from "../knowledge-base/api";
import { Feedback, LoadError } from "../knowledge-base/feedback";
import { useAction, useCollection } from "../knowledge-base/use-api";
import type { IndexCandidate } from "./types";

export function IndexPublisher({
  path,
  onPublished,
}: {
  path: string;
  onPublished: (index: { indexVersionId: string; reused: boolean }) => void;
}) {
  const { collection, refresh } = useCollection<IndexCandidate>(path + "/candidates");
  const action = useAction();
  const documents = new Map<string, IndexCandidate[]>();
  for (const run of collection?.items ?? []) {
    const runs = documents.get(run.documentId);
    if (runs) runs.push(run);
    else documents.set(run.documentId, [run]);
  }

  function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ingestionRunIds = new FormData(event.currentTarget)
      .getAll("ingestionRunId")
      .filter(Boolean);
    void action.run("publish", async () => {
      if (!ingestionRunIds.length) throw new Error("Select at least one ingestion run.");
      const index = await request<{ indexVersionId: string; reused: boolean }>(
        path,
        jsonRequest("POST", { ingestionRunIds }),
      );
      onPublished(index);
      return "Index version published.";
    });
  }

  return (
    <div className="retrieval-card">
      {!collection && <p role="status">Loading ready ingestion runs…</p>}
      {collection?.error && <LoadError message={collection.error} retry={refresh} />}
      {collection && !collection.error && documents.size === 0 && (
        <p className="muted">Process a source file to publish an index.</p>
      )}
      {!!documents.size && !collection?.error && (
        <form onSubmit={publish}>
          <fieldset className="retrieval-form" disabled={!!action.pending}>
            <legend>Choose one ready run per source, using the same embedding model</legend>
            {[...documents.values()]
              .sort((left, right) => left[0].filename.localeCompare(right[0].filename))
              .map((runs) => {
                const ordered = runs.toSorted(
                  (left, right) =>
                    right.version - left.version || right.startedAt.localeCompare(left.startedAt),
                );
                const source = ordered[0];
                return (
                  <div className="retrieval-field" key={source.documentId}>
                    <label htmlFor={`index-source-${source.documentId}`}>{source.filename}</label>
                    <select
                      id={`index-source-${source.documentId}`}
                      name="ingestionRunId"
                      defaultValue={source.ingestionRunId}
                    >
                      <option value="">Skip this source</option>
                      {ordered.map((run) => (
                        <option key={run.ingestionRunId} value={run.ingestionRunId}>
                          v{run.version} · {run.sizeTokens} tokens · overlap {run.overlapTokens} ·{" "}
                          {run.embeddingModel} · {new Date(run.startedAt).toLocaleString()}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
            <button className="button primary" type="submit">
              {action.pending ? "Publishing…" : "Publish index"}
            </button>
          </fieldset>
        </form>
      )}
      <Feedback feedback={action.feedback} />
    </div>
  );
}
