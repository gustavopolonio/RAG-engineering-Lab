"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { jsonRequest, request } from "../knowledge-base/api";
import { useAction, useCollection } from "../knowledge-base/use-api";
import { PanelHeading } from "../ui/display";
import { Busy, LoadError } from "../ui/feedback";
import { formatDate } from "../ui/format";
import type { IndexCandidate } from "./types";

export function IndexPublisher({
  path,
  sourcesHref,
  onPublished,
  onCancel,
}: {
  path: string;
  sourcesHref: string;
  onPublished: (indexVersionId: string) => void;
  onCancel: () => void;
}) {
  const { collection, refresh } = useCollection<IndexCandidate>(path + "/candidates");
  const [error, setError] = useState("");
  const action = useAction();
  const documents = Map.groupBy(collection?.items ?? [], ({ documentId }) => documentId);

  function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ingestionRunIds = new FormData(event.currentTarget)
      .getAll("ingestionRunId")
      .filter(Boolean);
    if (!ingestionRunIds.length) {
      setError("Select at least one ingestion run.");
      return;
    }
    setError("");
    void action.run("publish", async () => {
      const index = await request<{ indexVersionId: string; reused: boolean }>(
        path,
        jsonRequest("POST", { ingestionRunIds }),
      );
      onPublished(index.indexVersionId);
      return index.reused ? "Selected the existing index version." : "Index version published.";
    });
  }

  if (!collection) return <Busy>Loading ready ingestion runs…</Busy>;
  if (collection.error) return <LoadError message={collection.error} retry={refresh} />;
  if (documents.size === 0) {
    return (
      <div className="notice">
        <span>Process a source file to publish an index.</span>
        <Link className="text-link" href={sourcesHref}>
          Open knowledge bases
        </Link>
      </div>
    );
  }

  return (
    <form className="panel" onSubmit={publish}>
      <PanelHeading title="Publish an index">
        Choose one ready run for each source. All runs must use the same embedding model.
      </PanelHeading>
      <fieldset className="stack" disabled={!!action.pending}>
        <div className="two-columns large">
          {[...documents.values()]
            .sort((left, right) => left[0].filename.localeCompare(right[0].filename))
            .map((runs) => {
              const ordered = runs.toSorted(
                (left, right) =>
                  right.version - left.version || right.startedAt.localeCompare(left.startedAt),
              );
              const source = ordered[0];
              return (
                <label className="field" key={source.documentId}>
                  <span>{source.filename}</span>
                  <select name="ingestionRunId" defaultValue={source.ingestionRunId}>
                    <option value="">Skip this source</option>
                    {ordered.map((run) => (
                      <option key={run.ingestionRunId} value={run.ingestionRunId}>
                        Version {run.version}, {run.sizeTokens} tokens, {run.overlapTokens} overlap,{" "}
                        {run.embeddingModel}, {formatDate(run.startedAt)}
                      </option>
                    ))}
                  </select>
                </label>
              );
            })}
        </div>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="button-row">
          <button className="button primary" type="submit">
            {action.pending ? "Publishing…" : "Publish index"}
          </button>
          <button className="button" type="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </fieldset>
    </form>
  );
}
