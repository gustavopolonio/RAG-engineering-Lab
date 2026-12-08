"use client";

import { useState, type FormEvent } from "react";
import { jsonRequest, request } from "../knowledge-base/api";
import { Feedback, LoadError } from "../knowledge-base/feedback";
import { useAction, useCollection } from "../knowledge-base/use-api";
import { IndexPublisher } from "./publisher";
import type { IndexVersion, SearchResult } from "./types";

export function RetrievalPanel({
  projectPath,
  knowledgeBasePath,
}: {
  projectPath: string;
  knowledgeBasePath: string;
}) {
  const indexPath = knowledgeBasePath + "/index-versions";
  const { collection, refresh, updatesPaused } = useCollection<IndexVersion>(
    indexPath,
    knowledgeBasePath + "/documents/events",
  );
  const [publishing, setPublishing] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const [publicationNotice, setPublicationNotice] = useState("");
  const indexes = collection?.items ?? [];
  const selected = selectedId
    ? indexes.find(({ indexVersionId }) => indexVersionId === selectedId)
    : (indexes.find(({ unavailable }) => !unavailable) ?? indexes[0]);

  return (
    <section className="retrieval-panel" aria-labelledby="retrieval-title">
      <div className="section-heading">
        <h3 id="retrieval-title">Retrieval tester</h3>
        <button
          className="button"
          type="button"
          aria-expanded={publishing}
          onClick={() => setPublishing(!publishing)}
        >
          {publishing ? "Cancel" : "New index"}
        </button>
      </div>
      {publishing && (
        <IndexPublisher
          path={indexPath}
          onPublished={({ indexVersionId, reused }) => {
            setSelectedId(indexVersionId);
            setPublishing(false);
            setPublicationNotice(
              reused ? "Selected the existing index version." : "Index version published.",
            );
            refresh();
          }}
        />
      )}
      {publicationNotice && <Feedback feedback={{ error: false, message: publicationNotice }} />}
      {!collection && <p role="status">Loading index versions…</p>}
      {collection?.error && <LoadError message={collection.error} retry={refresh} />}
      {updatesPaused && (
        <p className="muted" role="status">
          Live index updates paused. Reconnecting…
        </p>
      )}
      {collection && !collection.error && indexes.length === 0 && (
        <p className="muted">Publish an index from ready ingestion runs to run a search.</p>
      )}
      {!!indexes.length && (
        <div className="retrieval-field">
          <label htmlFor="retrieval-index-version">Index version</label>
          <select
            id="retrieval-index-version"
            value={selected?.indexVersionId ?? ""}
            onChange={(event) => {
              setSelectedId(event.target.value);
              setPublicationNotice("");
            }}
          >
            {!selected && <option value="">Choose an index</option>}
            {indexes.map((index) => (
              <option key={index.indexVersionId} value={index.indexVersionId}>
                {new Date(index.createdAt).toLocaleString()} · {index.members.length}{" "}
                {index.members.length === 1 ? "source" : "sources"} · {index.embeddingModel} ·{" "}
                {index.indexVersionId.slice(0, 8)}
                {index.unavailable ? " · Unavailable" : ""}
              </option>
            ))}
          </select>
        </div>
      )}
      {selected && (
        <details className="retrieval-card retrieval-members">
          <summary>Index sources and settings</summary>
          <p className="muted">
            {selected.embeddingModel} · {selected.dimensions} dimensions
          </p>
          <ul>
            {selected.members.map((member) => (
              <li key={member.ingestionRunId}>
                <strong>{member.filename}</strong> · v{member.version} · {member.sizeTokens} tokens
                · overlap {member.overlapTokens}
              </li>
            ))}
          </ul>
        </details>
      )}
      {selected?.unavailable && (
        <p className="notice error" role="status">
          A source in this index was deleted. Select or publish another index.
        </p>
      )}
      <RetrievalSearch
        path={projectPath + "/retrieval/search"}
        indexVersionId={
          !collection?.error && !selected?.unavailable ? selected?.indexVersionId : undefined
        }
        onSearchError={refresh}
      />
    </section>
  );
}

function RetrievalSearch({
  path,
  indexVersionId,
  onSearchError,
}: {
  path: string;
  indexVersionId?: string;
  onSearchError: () => void;
}) {
  const action = useAction();
  const [submission, setSubmission] = useState<{ indexVersionId: string; query: string }>();
  const [result, setResult] = useState<SearchResult>();
  const current = submission?.indexVersionId === indexVersionId && !!indexVersionId;

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!indexVersionId || action.pending) return;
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
    <>
      <form className="retrieval-card retrieval-search" onSubmit={search} hidden={!indexVersionId}>
        <fieldset className="retrieval-form" disabled={!indexVersionId || !!action.pending}>
          <label className="retrieval-field">
            <span>Question</span>
            <textarea name="query" required rows={3} placeholder="What is the return window?" />
          </label>
          <div className="retrieval-options">
            <label className="retrieval-field">
              <span>Top K</span>
              <input type="number" name="topK" min="1" max="50" defaultValue="5" required />
            </label>
            <label className="retrieval-field">
              <span>Minimum similarity</span>
              <input
                type="number"
                name="minSimilarity"
                min="-1"
                max="1"
                step="any"
                placeholder="Optional"
              />
            </label>
          </div>
          <button type="submit" className="button primary">
            {action.pending ? "Searching…" : "Search chunks"}
          </button>
        </fieldset>
      </form>
      {current && <Feedback feedback={action.feedback} />}
      {current && result && result.matches.length > 0 && (
        <section className="retrieval-results" aria-label="Ranked matches">
          <h4>Matches for “{submission?.query}”</h4>
          <ol>
            {result.matches.map((match, rank) => (
              <li key={match.chunkId} className="retrieval-card retrieval-match">
                <div className="retrieval-match-heading">
                  <h5>
                    <span className="muted">{rank + 1}.</span> {match.filename}
                  </h5>
                  <span className="retrieval-score">Similarity {match.similarity.toFixed(4)}</span>
                </div>
                <p className="muted">
                  Chunk {match.position + 1} · {match.tokenCount}{" "}
                  {match.tokenCount === 1 ? "token" : "tokens"} · bytes [{match.startByte},{" "}
                  {match.endByte}) · tokens [{match.startToken}, {match.endToken})
                </p>
                <pre className="source-text">{match.content}</pre>
                <details className="retrieval-identifiers">
                  <summary>Source identifiers</summary>
                  <p>Document version {match.documentVersionId}</p>
                  <p>Chunk {match.chunkId}</p>
                </details>
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}
