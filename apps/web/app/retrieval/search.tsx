"use client";

import { useState, type FormEvent } from "react";
import { jsonRequest, request } from "../knowledge-base/api";
import { useAction } from "../knowledge-base/use-api";
import { chunkingSummary } from "../pipelines/versions";
import { Facts, PanelHeading } from "../ui/display";
import { Busy, EmptyState } from "../ui/feedback";
import { formatCount, formatDate, plural } from "../ui/format";
import { RankedMatches } from "./ranked-matches";
import type { IndexVersion, SearchResult } from "./types";

export function RetrievalSearch({
  path,
  indexes,
  selected,
  enabled,
  onSelect,
  onSearchError,
}: {
  path: string;
  indexes: IndexVersion[];
  selected?: IndexVersion;
  enabled: boolean;
  onSelect: (indexVersionId: string) => void;
  onSearchError: () => void;
}) {
  const action = useAction();
  const [submission, setSubmission] = useState<{ indexVersionId: string; query: string }>();
  const [result, setResult] = useState<SearchResult>();
  const usable = enabled && !!selected && !selected.unavailable;
  const current = usable && submission?.indexVersionId === selected.indexVersionId;
  const matches = current ? result?.matches : undefined;

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!usable || action.pending) return;
    const { indexVersionId } = selected;
    const data = new FormData(event.currentTarget);
    const query = String(data.get("query") ?? "").trim();
    const minSimilarity = data.get("minSimilarity");
    void action.run("search", async () => {
      setSubmission({ indexVersionId, query });
      setResult(undefined);
      try {
        const response = await request<SearchResult>(
          path,
          jsonRequest("POST", {
            indexVersionId,
            query,
            topK: Number(data.get("topK")),
            ...(minSimilarity ? { minSimilarity: Number(minSimilarity) } : {}),
          }),
        );
        setResult(response);
        return response.matches.length === 0
          ? "No chunks met the search criteria."
          : `${response.matches.length} ${response.matches.length === 1 ? "match" : "matches"} found.`;
      } catch (error) {
        onSearchError();
        throw error;
      }
    });
  }

  return (
    <div className="columns">
      <section className="panel" aria-label="Search">
        <PanelHeading title="Search" />
        <div className="stack">
          <label className="field">
            <span>Index version</span>
            <select
              value={selected?.indexVersionId ?? ""}
              onChange={(event) => onSelect(event.target.value)}
            >
              {!selected && <option value="">Choose an index</option>}
              {indexes.map((index) => (
                <option key={index.indexVersionId} value={index.indexVersionId}>
                  {formatDate(index.createdAt)}, {plural(index.members.length, "source")},{" "}
                  {index.embeddingModel}, {index.indexVersionId.slice(0, 8)}
                  {index.unavailable ? ", unavailable" : ""}
                </option>
              ))}
            </select>
          </label>
          {selected && (
            <div className="inset stack tight">
              <Facts
                layout="single"
                items={[
                  [
                    "Embedding",
                    `${selected.embeddingModel}, ${formatCount(selected.dimensions)} dimensions`,
                  ],
                  ["Chunking", chunkingSummary(selected.members)],
                ]}
              />
              <details className="more">
                <summary>{plural(selected.members.length, "source")} in this index</summary>
                <ul className="stack tight small">
                  {selected.members.map((member) => (
                    <li key={member.ingestionRunId}>
                      {member.filename}
                      <div className="muted">
                        Version {member.version}, {member.sizeTokens} tokens, {member.overlapTokens}{" "}
                        overlap
                      </div>
                    </li>
                  ))}
                </ul>
              </details>
            </div>
          )}
          {selected?.unavailable && (
            <p className="notice red" role="status">
              A source in this index was deleted. Select or publish another index.
            </p>
          )}
          <form onSubmit={search} hidden={!usable}>
            <fieldset className="stack" disabled={!usable || !!action.pending}>
              <label className="field">
                <span>Question</span>
                <textarea name="query" required rows={3} placeholder="What is the return window?" />
              </label>
              <div className="two-columns">
                <label className="field">
                  <span>Top K</span>
                  <input type="number" name="topK" min="1" max="50" defaultValue="5" required />
                </label>
                <label className="field">
                  <span>Minimum similarity</span>
                  <input
                    type="number"
                    name="minSimilarity"
                    min="-1"
                    max="1"
                    step="any"
                    placeholder="No cutoff"
                  />
                </label>
              </div>
              <button type="submit" className="button primary">
                {action.pending ? "Searching…" : "Search chunks"}
              </button>
            </fieldset>
          </form>
        </div>
      </section>
      {usable && (
        <section className="wider stack" aria-label="Ranked passages">
          {action.pending && <Busy>Searching…</Busy>}
          {!action.pending && !matches && (
            <EmptyState title="No search yet">
              Ask a question to see the passages this index returns, ranked by similarity.
            </EmptyState>
          )}
          {matches?.length === 0 && (
            <EmptyState title="No chunks met the search criteria">
              Lower the minimum similarity, or ask another question.
            </EmptyState>
          )}
          {!!matches?.length && (
            <>
              <div className="results-heading">
                <h2>{plural(matches.length, "passage")} found</h2>
                <p>Ranked by cosine similarity to “{submission?.query}”.</p>
              </div>
              <RankedMatches matches={matches} />
            </>
          )}
        </section>
      )}
    </div>
  );
}
