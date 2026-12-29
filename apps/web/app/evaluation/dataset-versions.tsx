"use client";

import { useState, type ReactNode } from "react";
import { useCollection } from "../knowledge-base/use-api";
import { Busy, EmptyState, LoadError } from "../ui/feedback";
import { formatDate } from "../ui/format";
import { DraftEditor } from "./draft-editor";
import { ImportDatasetVersion } from "./import-form";
import { PublishedCases } from "./published-cases";
import { EvaluationRunPanel } from "./run-panel";
import { useEvaluationSources } from "./sources";
import type { DatasetVersion, EvaluationDataset, TestCase } from "./types";

export type DatasetView = "cases" | "evaluate";

export function DatasetVersions({
  dataset,
  projectPath,
  pagePath,
  versionsPath,
  view,
  setView,
  drafting,
  setDrafting,
}: {
  dataset: EvaluationDataset;
  projectPath: string;
  pagePath: string;
  versionsPath: string;
  view: DatasetView;
  setView: (view: DatasetView) => void;
  drafting: boolean;
  setDrafting: (drafting: boolean) => void;
}) {
  const { collection, refresh } = useCollection<DatasetVersion>(versionsPath);
  const { catalog, refresh: refreshSources } = useEvaluationSources(projectPath);
  const [published, setPublished] = useState<DatasetVersion>();
  const [selectedId, setSelectedId] = useState("");
  const [importing, setImporting] = useState(false);
  const loaded = collection?.items ?? [];
  const versions =
    published && !loaded.some(({ id }) => id === published.id) ? [published, ...loaded] : loaded;
  const selected = versions.find(({ id }) => id === selectedId) ?? versions[0];
  const nextVersion = (versions[0]?.version ?? 0) + 1;

  function onPublished(version: DatasetVersion) {
    setPublished(version);
    setSelectedId(version.id);
    setDrafting(false);
    setImporting(false);
    setView("cases");
    refresh();
  }

  const importButton = (
    <button
      className="button"
      type="button"
      disabled={!collection || !!collection.error}
      onClick={() => setImporting(true)}
    >
      Import JSON
    </button>
  );
  const versionPicker = selected && (
    <select
      className="picker"
      aria-label="Dataset version"
      value={selected.id}
      onChange={(event) => setSelectedId(event.target.value)}
    >
      {versions.map(({ id, version, createdAt }) => (
        <option key={id} value={id}>
          Version {version}, {formatDate(createdAt)}
        </option>
      ))}
    </select>
  );

  return (
    <>
      {!collection && !selected && <Busy>Loading versions…</Busy>}
      {collection?.error && <LoadError message={collection.error} retry={refresh} />}
      {collection && !collection.error && !selected && !drafting && (
        <EmptyState
          title="No published version yet"
          action={
            <>
              <button
                className="button primary"
                type="button"
                onClick={() => {
                  setView("cases");
                  setDrafting(true);
                }}
              >
                Create first version
              </button>
              {importButton}
            </>
          }
        >
          Publish the first version to save your test cases.
        </EmptyState>
      )}
      {!selected && drafting && (
        <DraftEditor
          versionsPath={versionsPath}
          nextVersion={nextVersion}
          cases={[]}
          catalog={catalog}
          refreshSources={refreshSources}
          onCancel={() => setDrafting(false)}
          onPublished={onPublished}
        />
      )}
      {selected && (
        <VersionCases
          key={selected.id}
          path={versionsPath + "/" + encodeURIComponent(selected.id) + "/cases"}
        >
          {(cases) =>
            view === "evaluate" ? (
              <EvaluationRunPanel
                dataset={dataset}
                version={selected}
                versionPicker={versions.length > 1 ? versionPicker : undefined}
                cases={cases}
                projectPath={projectPath}
                pagePath={pagePath}
              />
            ) : drafting ? (
              <DraftEditor
                versionsPath={versionsPath}
                baseVersion={selected}
                nextVersion={nextVersion}
                cases={cases}
                catalog={catalog}
                refreshSources={refreshSources}
                onCancel={() => setDrafting(false)}
                onPublished={onPublished}
              />
            ) : (
              <PublishedCases
                cases={cases}
                catalog={catalog}
                actions={
                  <>
                    {versionPicker}
                    {importButton}
                    <button
                      className="button primary"
                      type="button"
                      onClick={() => setDrafting(true)}
                    >
                      Edit in new version
                    </button>
                  </>
                }
              />
            )
          }
        </VersionCases>
      )}
      {importing && (
        <ImportDatasetVersion
          projectPath={projectPath}
          versionsPath={versionsPath}
          onClose={() => setImporting(false)}
          onPublished={onPublished}
        />
      )}
    </>
  );
}

function VersionCases({
  path,
  children,
}: {
  path: string;
  children: (cases: TestCase[]) => ReactNode;
}) {
  const { collection, refresh } = useCollection<TestCase>(path);
  if (collection?.error) return <LoadError message={collection.error} retry={refresh} />;
  if (!collection) return <Busy>Loading test cases…</Busy>;
  return children(collection.items);
}
