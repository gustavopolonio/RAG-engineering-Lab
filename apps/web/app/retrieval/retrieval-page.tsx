"use client";

import Link from "next/link";
import { useState } from "react";
import type { KnowledgeBase } from "../knowledge-base/api";
import { useCollection } from "../knowledge-base/use-api";
import { chunkingSummary } from "../pipelines/versions";
import { Page } from "../shell/page-frame";
import { useProject } from "../shell/project-context";
import { useSelection } from "../shell/use-selection";
import { Tabs } from "../ui/display";
import { Busy, Chip, EmptyState, LoadError } from "../ui/feedback";
import { formatDate } from "../ui/format";
import { IndexPublisher } from "./publisher";
import { RetrievalSearch } from "./search";
import type { IndexVersion } from "./types";

type View = "search" | "indexes";

export function RetrievalPage() {
  const { apiPath, pagePath } = useProject();
  const basesPath = apiPath + "/knowledge-bases";
  const { collection, refresh } = useCollection<KnowledgeBase>(basesPath);
  const { selection, select } = useSelection();
  const [view, setView] = useState<View>("search");
  const [publishing, setPublishing] = useState(false);
  const bases = collection?.items ?? [];
  const base = bases.find(({ id }) => id === selection("kb")) ?? bases[0];

  function openPublisher() {
    setView("indexes");
    setPublishing(true);
  }

  return (
    <Page
      section="Retrieval"
      title="Retrieval"
      description="Ask a question and see which passages the search finds, before any answer is generated."
      actions={
        base && (
          <>
            <select
              className="picker"
              aria-label="Knowledge base"
              value={base.id}
              onChange={(event) => {
                select({ kb: event.target.value });
                setPublishing(false);
              }}
            >
              {bases.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
            <button className="button primary" type="button" onClick={openPublisher}>
              Publish new index
            </button>
          </>
        )
      }
      tabs={
        base && (
          <Tabs<View>
            label="Retrieval views"
            choices={[
              { id: "search", label: "Search" },
              { id: "indexes", label: "Index versions" },
            ]}
            value={view}
            onChange={setView}
          />
        )
      }
    >
      {!collection && <Busy>Loading knowledge bases…</Busy>}
      {collection?.error && <LoadError message={collection.error} retry={refresh} />}
      {collection && !collection.error && !base && (
        <EmptyState
          title="No knowledge base to search"
          action={
            <Link className="button primary" href={pagePath + "/knowledge-bases"}>
              Open knowledge bases
            </Link>
          }
        >
          Create a knowledge base and process a source file first.
        </EmptyState>
      )}
      {base && (
        <KnowledgeBaseRetrieval
          key={base.id}
          searchPath={apiPath + "/retrieval/search"}
          knowledgeBasePath={basesPath + "/" + encodeURIComponent(base.id)}
          sourcesHref={pagePath + "/knowledge-bases?kb=" + encodeURIComponent(base.id)}
          view={view}
          setView={setView}
          publishing={publishing}
          setPublishing={setPublishing}
        />
      )}
    </Page>
  );
}

function KnowledgeBaseRetrieval({
  searchPath,
  knowledgeBasePath,
  sourcesHref,
  view,
  setView,
  publishing,
  setPublishing,
}: {
  searchPath: string;
  knowledgeBasePath: string;
  sourcesHref: string;
  view: View;
  setView: (view: View) => void;
  publishing: boolean;
  setPublishing: (publishing: boolean) => void;
}) {
  const indexPath = knowledgeBasePath + "/index-versions";
  const { collection, refresh, updatesPaused } = useCollection<IndexVersion>(
    indexPath,
    knowledgeBasePath + "/documents/events",
  );
  const [selectedId, setSelectedId] = useState("");
  const indexes = collection?.items ?? [];
  const selected = selectedId
    ? indexes.find(({ indexVersionId }) => indexVersionId === selectedId)
    : (indexes.find(({ unavailable }) => !unavailable) ?? indexes[0]);

  function openSearch(indexVersionId: string) {
    setSelectedId(indexVersionId);
    setPublishing(false);
    setView("search");
  }

  return (
    <>
      {!collection && <Busy>Loading index versions…</Busy>}
      {collection?.error && <LoadError message={collection.error} retry={refresh} />}
      {updatesPaused && (
        <p className="notice amber" role="status">
          Live index updates paused. Reconnecting…
        </p>
      )}
      {view === "indexes" && publishing && (
        <IndexPublisher
          path={indexPath}
          sourcesHref={sourcesHref}
          onPublished={(indexVersionId) => {
            openSearch(indexVersionId);
            refresh();
          }}
          onCancel={() => setPublishing(false)}
        />
      )}
      {collection &&
        !collection.error &&
        indexes.length === 0 &&
        !(view === "indexes" && publishing) && (
          <EmptyState
            title="No index yet"
            action={
              <button
                className="button primary"
                type="button"
                onClick={() => {
                  setView("indexes");
                  setPublishing(true);
                }}
              >
                Publish new index
              </button>
            }
          >
            Publish an index from ready ingestion runs to run a search.
          </EmptyState>
        )}
      {indexes.length > 0 && (
        <>
          <div hidden={view !== "search"}>
            <RetrievalSearch
              path={searchPath}
              indexes={indexes}
              selected={selected}
              enabled={!collection?.error}
              onSelect={setSelectedId}
              onSearchError={refresh}
            />
          </div>
          {view === "indexes" && <IndexTable indexes={indexes} onSearch={openSearch} />}
        </>
      )}
    </>
  );
}

function IndexTable({
  indexes,
  onSearch,
}: {
  indexes: IndexVersion[];
  onSearch: (indexVersionId: string) => void;
}) {
  return (
    <div className="table-frame">
      <table className="data-table roomy">
        <thead>
          <tr>
            <th scope="col">Index version</th>
            <th scope="col">Chunking</th>
            <th scope="col">Embedding model</th>
            <th scope="col">Sources</th>
            <th scope="col">Status</th>
            <th scope="col">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {indexes.map((index) => (
            <tr key={index.indexVersionId}>
              <th scope="row">
                {formatDate(index.createdAt)}
                <small>{index.indexVersionId.slice(0, 8)}</small>
              </th>
              <td>{chunkingSummary(index.members)}</td>
              <td>{index.embeddingModel}</td>
              <td>{index.members.length}</td>
              <td>
                {index.unavailable ? (
                  <>
                    <Chip tone="red">Unavailable</Chip>
                    <small>A source was deleted</small>
                  </>
                ) : (
                  <Chip tone="green">Available</Chip>
                )}
              </td>
              <td>
                <button
                  className="text-button"
                  type="button"
                  aria-label={"Search index " + index.indexVersionId.slice(0, 8)}
                  onClick={() => onSearch(index.indexVersionId)}
                >
                  Search
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
