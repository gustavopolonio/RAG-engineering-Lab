"use client";

import { useState } from "react";
import { LoadError } from "../knowledge-base/feedback";
import { useCollection } from "../knowledge-base/use-api";
import { DraftEditor, scoringLabel, type SourceCatalog } from "./case-editor";
import { ImportDatasetVersion } from "./import-form";
import { EvaluationRunPanel } from "./run-panel";
import { sourceLabel, useEvaluationSources } from "./sources";
import type { DatasetVersion, EvaluationDataset, TestCase } from "./types";

export function DatasetEditor({
  dataset,
  projectPath,
  versionsPath,
}: {
  dataset: EvaluationDataset;
  projectPath: string;
  versionsPath: string;
}) {
  const { collection, refresh } = useCollection<DatasetVersion>(versionsPath);
  const { catalog, refresh: refreshSources } = useEvaluationSources(projectPath);
  const [published, setPublished] = useState<DatasetVersion>();
  const [selectedId, setSelectedId] = useState("");
  const [editing, setEditing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [view, setView] = useState<"cases" | "evaluate">("cases");
  const versions = collection?.items ?? [];
  const history =
    published && !versions.some(({ id }) => id === published.id)
      ? [published, ...versions]
      : versions;
  const selected = history.find(({ id }) => id === selectedId) ?? history[0];

  function onPublished(version: DatasetVersion) {
    setPublished(version);
    setSelectedId(version.id);
    setEditing(false);
    setImporting(false);
    setView("cases");
    refresh();
  }

  return (
    <div className="pipeline-editor">
      <section className="retrieval-card pipeline-card" aria-labelledby="dataset-versions-heading">
        <div className="section-heading">
          <h3 id="dataset-versions-heading">Published versions</h3>
          <div className="button-row">
            <span className="muted">
              {history.length} {history.length === 1 ? "version" : "versions"}
            </span>
            <button
              className="button"
              type="button"
              disabled={editing || importing || !collection || !!collection.error}
              onClick={() => setImporting(true)}
            >
              Import JSON
            </button>
          </div>
        </div>
        {collection?.error && <LoadError message={collection.error} retry={refresh} />}
        {!collection && !selected && <p role="status">Loading versions…</p>}
        {selected && (
          <label className="retrieval-field">
            Dataset version
            <select
              value={selected.id}
              disabled={editing || importing}
              onChange={(event) => setSelectedId(event.target.value)}
            >
              {history.map(({ id, version, createdAt }) => (
                <option key={id} value={id}>
                  Version {version} · {new Date(createdAt).toLocaleString()}
                </option>
              ))}
            </select>
          </label>
        )}
        {collection && !collection.error && !selected && !editing && !importing && (
          <>
            <p className="muted">Publish the first version to save your test cases.</p>
            <button
              className="button primary evaluation-start-button"
              type="button"
              onClick={() => setEditing(true)}
            >
              Create first version
            </button>
          </>
        )}
      </section>
      {importing && (
        <ImportDatasetVersion
          projectPath={projectPath}
          versionsPath={versionsPath}
          onCancel={() => setImporting(false)}
          onPublished={onPublished}
        />
      )}
      {selected && !importing && (
        <>
          <nav className="workspace-views evaluation-tabs" aria-label="Dataset views">
            <button
              type="button"
              aria-pressed={view === "cases"}
              onClick={() => setView("cases")}
              disabled={editing}
            >
              Test cases
            </button>
            <button
              type="button"
              aria-pressed={view === "evaluate"}
              onClick={() => setView("evaluate")}
              disabled={editing}
            >
              Evaluate
            </button>
          </nav>
          <DatasetVersionPanel
            key={selected.id}
            dataset={dataset}
            projectPath={projectPath}
            versionsPath={versionsPath}
            version={selected}
            editing={editing}
            setEditing={setEditing}
            view={view}
            catalog={catalog}
            refreshSources={refreshSources}
            onPublished={onPublished}
          />
        </>
      )}
      {!selected && editing && (
        <DraftEditor
          versionsPath={versionsPath}
          cases={[]}
          catalog={catalog}
          refreshSources={refreshSources}
          onCancel={() => setEditing(false)}
          onPublished={onPublished}
        />
      )}
    </div>
  );
}

function DatasetVersionPanel({
  dataset,
  projectPath,
  versionsPath,
  version,
  editing,
  setEditing,
  view,
  catalog,
  refreshSources,
  onPublished,
}: {
  dataset: EvaluationDataset;
  projectPath: string;
  versionsPath: string;
  version: DatasetVersion;
  editing: boolean;
  setEditing: (editing: boolean) => void;
  view: "cases" | "evaluate";
  catalog?: SourceCatalog;
  refreshSources: () => void;
  onPublished: (version: DatasetVersion) => void;
}) {
  const { collection, refresh } = useCollection<TestCase>(
    versionsPath + "/" + encodeURIComponent(version.id) + "/cases",
  );
  if (collection?.error) return <LoadError message={collection.error} retry={refresh} />;
  if (!collection)
    return (
      <p role="status" className="muted">
        Loading test cases…
      </p>
    );
  const cases = collection.items;
  return (
    <>
      {view === "cases" &&
        (editing ? (
          <DraftEditor
            versionsPath={versionsPath}
            baseVersion={version}
            cases={cases}
            catalog={catalog}
            refreshSources={refreshSources}
            onCancel={() => setEditing(false)}
            onPublished={onPublished}
          />
        ) : (
          <section
            className="retrieval-card pipeline-card"
            aria-labelledby="published-cases-heading"
          >
            <div className="section-heading">
              <div>
                <h3 id="published-cases-heading">
                  Version {version.version} · {cases.length} {cases.length === 1 ? "case" : "cases"}
                </h3>
                <p className="muted">Published snapshot</p>
              </div>
              <button className="button primary" type="button" onClick={() => setEditing(true)}>
                Edit in new version
              </button>
            </div>
            {cases.length === 0 && (
              <div className="source-empty">
                <p>No test cases in this version.</p>
                <span>Start a new version to add questions.</span>
              </div>
            )}
            <ol className="evaluation-published-cases">
              {cases.map((testCase, index) => (
                <PublishedCase
                  key={testCase.id}
                  testCase={testCase}
                  position={index + 1}
                  catalog={catalog}
                />
              ))}
            </ol>
          </section>
        ))}
      <div hidden={view !== "evaluate"}>
        {view === "evaluate" && (
          <EvaluationRunPanel
            dataset={dataset}
            version={version}
            cases={cases}
            projectPath={projectPath}
          />
        )}
      </div>
    </>
  );
}

function PublishedCase({
  testCase,
  position,
  catalog,
}: {
  testCase: TestCase;
  position: number;
  catalog?: SourceCatalog;
}) {
  const labels = testCase.expectedRelevantSourceIds;
  return (
    <li>
      <details className="evaluation-published-case">
        <summary>
          <span className="evaluation-case-number">{position}</span>
          <div className="evaluation-case-title">
            <span>{testCase.question}</span>
            <small>
              {scoringLabel(testCase.scoringConfig)}
              {testCase.category ? " · " + testCase.category : ""}
            </small>
          </div>
          <span className="status">
            {testCase.expectedOutcome === "answered"
              ? "Answered"
              : testCase.expectedOutcome === "insufficient_evidence"
                ? "Abstain"
                : "Any outcome"}
          </span>
        </summary>
        <div className="evaluation-case-body">
          <dl className="evaluation-case-details">
            <div>
              <dt>Expected answer</dt>
              <dd>{testCase.expectedAnswer ?? "Unspecified"}</dd>
            </div>
            {testCase.scoringConfig?.method === "llm_judge" && (
              <div>
                <dt>Grading rubric</dt>
                <dd>{testCase.scoringConfig.rubric}</dd>
              </div>
            )}
            {testCase.scoringConfig?.method === "deterministic" &&
              testCase.scoringConfig.rule === "exact_match" && (
                <div>
                  <dt>Case sensitivity</dt>
                  <dd>{testCase.scoringConfig.caseSensitive ? "Sensitive" : "Insensitive"}</dd>
                </div>
              )}
            <div>
              <dt>Expected sources</dt>
              <dd>
                {labels === null ? (
                  "Unlabeled"
                ) : labels.length === 0 ? (
                  "No relevant sources"
                ) : (
                  <ul>
                    {labels.map((id) => {
                      const source = catalog?.items.find((item) => item.id === id);
                      return (
                        <li key={id}>
                          {source
                            ? sourceLabel(source)
                            : (catalog && !catalog.error ? "Unavailable source · " : "") + id}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </dd>
            </div>
            <div>
              <dt>Safety constraint</dt>
              <dd>{testCase.safetyConstraint ?? "Unspecified"}</dd>
            </div>
            {testCase.tags.length > 0 && (
              <div>
                <dt>Tags</dt>
                <dd className="evaluation-tags">
                  {testCase.tags.map((tag) => (
                    <span className="evaluation-tag" key={tag}>
                      {tag}
                    </span>
                  ))}
                </dd>
              </div>
            )}
          </dl>
          <details className="retrieval-identifiers">
            <summary>Case identifiers</summary>
            <p>Case ID {testCase.caseId}</p>
            <p>Snapshot ID {testCase.id}</p>
          </details>
        </div>
      </details>
    </li>
  );
}
