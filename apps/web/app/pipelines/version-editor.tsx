"use client";

import { useState, type FormEvent } from "react";
import { jsonRequest, request, type KnowledgeBase } from "../knowledge-base/api";
import { LoadError } from "../knowledge-base/feedback";
import { useAction, useCollection } from "../knowledge-base/use-api";
import type { IndexVersion } from "../retrieval/types";
import { PipelinePlayground } from "./playground";
import type { PipelineVersion } from "./types";
import { chunkingSummary, VersionHistory } from "./version-history";

export function PipelineEditor({
  name,
  projectName,
  knowledgeBasesPath,
  versionsPath,
  onDuplicate,
  duplicatePending,
}: {
  name: string;
  projectName: string;
  knowledgeBasesPath: string;
  versionsPath: string;
  onDuplicate: (versionsPath: string, versionId: string, name: string) => void;
  duplicatePending: boolean;
}) {
  const { collection, refresh } = useCollection<PipelineVersion>(versionsPath);
  const [published, setPublished] = useState<PipelineVersion>();
  const [selectedId, setSelectedId] = useState("");
  const [view, setView] = useState<"configuration" | "playground">("configuration");
  const versions = collection?.items ?? [];
  const history =
    published && !versions.some(({ id }) => id === published.id)
      ? [published, ...versions]
      : versions;

  return (
    <section className="workspace-panel" aria-labelledby="pipeline-title">
      <div className="workspace-heading">
        <div>
          <p className="workspace-parent">{projectName}</p>
          <h2 id="pipeline-title">{name}</h2>
        </div>
      </div>
      <nav className="workspace-views" aria-label="Pipeline views">
        <button
          type="button"
          aria-pressed={view === "configuration"}
          onClick={() => setView("configuration")}
        >
          Configuration
        </button>
        <button
          type="button"
          aria-pressed={view === "playground"}
          onClick={() => setView("playground")}
        >
          Playground
        </button>
      </nav>
      <div className="pipeline-editor" hidden={view !== "configuration"}>
        <VersionForm
          knowledgeBasesPath={knowledgeBasesPath}
          versionsPath={versionsPath}
          onPublished={(version) => {
            setPublished(version);
            setSelectedId(version.id);
            refresh();
          }}
        />
        <VersionHistory
          versions={history}
          selectedId={selectedId}
          onSelect={setSelectedId}
          loading={!collection}
          error={collection?.error}
          retry={refresh}
          pipelineName={name}
          onDuplicate={(versionId, copyName) => onDuplicate(versionsPath, versionId, copyName)}
          duplicatePending={duplicatePending}
        />
      </div>
      <div className="pipeline-editor" hidden={view !== "playground"}>
        <PipelinePlayground
          versionsPath={versionsPath}
          versions={history}
          selectedId={selectedId}
          onSelect={setSelectedId}
          loading={!collection}
          error={collection?.error}
          retry={refresh}
        />
      </div>
    </section>
  );
}

function VersionForm({
  knowledgeBasesPath,
  versionsPath,
  onPublished,
}: {
  knowledgeBasesPath: string;
  versionsPath: string;
  onPublished: (version: PipelineVersion) => void;
}) {
  const { collection, refresh } = useCollection<KnowledgeBase>(knowledgeBasesPath);
  const [baseId, setBaseId] = useState("");
  const [selection, setSelection] = useState<{ baseId: string; indexId: string }>();
  const action = useAction();
  const bases = collection?.items ?? [];
  const base = bases.find(({ id }) => id === baseId) ?? bases[0];
  const indexId = selection?.baseId === base?.id ? selection?.indexId : "";

  function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!indexId || collection?.error) return;
    const form = new FormData(event.currentTarget);
    const minSimilarity = String(form.get("minSimilarity") ?? "");
    const promptInstructions = String(form.get("promptInstructions") ?? "");
    void action.run("publish", async () => {
      const version = await request<PipelineVersion>(
        versionsPath,
        jsonRequest("POST", {
          indexVersionId: indexId,
          generationModel: form.get("generationModel"),
          topK: Number(form.get("topK")),
          minSimilarity: minSimilarity === "" ? undefined : Number(minSimilarity),
          promptInstructions: promptInstructions.trim() ? promptInstructions : undefined,
        }),
      );
      onPublished(version);
      return `Version ${version.version} published.`;
    });
  }

  return (
    <section className="retrieval-card pipeline-card" aria-labelledby="pipeline-publish-heading">
      <h3 id="pipeline-publish-heading">Publish a version</h3>
      <form onSubmit={publish}>
        <fieldset className="retrieval-form" disabled={!!action.pending}>
          {!collection && <p role="status">Loading knowledge bases…</p>}
          {collection?.error && <LoadError message={collection.error} retry={refresh} />}
          {collection && !collection.error && !base && (
            <p className="muted">Create a knowledge base and publish an index to continue.</p>
          )}
          {base && !collection?.error && (
            <>
              <div className="retrieval-field">
                <label htmlFor="pipeline-base">Knowledge base</label>
                <select
                  id="pipeline-base"
                  value={base.id}
                  onChange={(event) => {
                    setBaseId(event.target.value);
                    setSelection(undefined);
                  }}
                >
                  {bases.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
              <IndexPicker
                key={base.id}
                path={knowledgeBasesPath + "/" + encodeURIComponent(base.id) + "/index-versions"}
                indexId={indexId ?? ""}
                onSelect={(value) => setSelection({ baseId: base.id, indexId: value })}
              />
            </>
          )}
          <div className="retrieval-field">
            <label htmlFor="pipeline-model">Generation model</label>
            <select id="pipeline-model" name="generationModel" defaultValue="gpt-6-luna">
              <option value="gpt-6-luna">GPT-6 Luna</option>
              <option value="gpt-6.1-terra">GPT-6.1 Terra</option>
            </select>
          </div>
          <div className="retrieval-options">
            <div className="retrieval-field">
              <label htmlFor="pipeline-top-k">Top K</label>
              <input
                id="pipeline-top-k"
                name="topK"
                type="number"
                min={1}
                max={50}
                defaultValue={5}
                required
              />
            </div>
            <div className="retrieval-field">
              <label htmlFor="pipeline-min-similarity">Minimum similarity</label>
              <input
                id="pipeline-min-similarity"
                name="minSimilarity"
                type="number"
                min={-1}
                max={1}
                step="any"
                placeholder="No cutoff"
              />
            </div>
          </div>
          <div className="retrieval-field">
            <label htmlFor="pipeline-prompt">Custom prompt instructions</label>
            <textarea
              id="pipeline-prompt"
              name="promptInstructions"
              rows={4}
              maxLength={4000}
              placeholder="Use the default prompt"
            />
          </div>
          <button
            className="button primary"
            type="submit"
            disabled={!indexId || !!collection?.error}
          >
            {action.pending ? "Publishing…" : "Publish version"}
          </button>
        </fieldset>
      </form>
    </section>
  );
}

function IndexPicker({
  path,
  indexId,
  onSelect,
}: {
  path: string;
  indexId: string;
  onSelect: (value: string) => void;
}) {
  const { collection, refresh } = useCollection<IndexVersion>(path);
  const indexes = collection?.items.filter(({ unavailable }) => !unavailable) ?? [];
  const selected = indexes.find(({ indexVersionId }) => indexVersionId === indexId);

  if (!collection) return <p role="status">Loading indexes…</p>;
  if (collection.error) {
    return (
      <LoadError
        message={collection.error}
        retry={() => {
          onSelect("");
          refresh();
        }}
      />
    );
  }
  if (indexes.length === 0) {
    return (
      <p className="muted">Publish a searchable index in this knowledge base’s Retrieval view.</p>
    );
  }

  return (
    <>
      <div className="retrieval-field">
        <label htmlFor="pipeline-index">Index version</label>
        <select
          id="pipeline-index"
          value={selected?.indexVersionId ?? ""}
          onChange={(event) => onSelect(event.target.value)}
          required
        >
          <option value="">Select an index</option>
          {indexes.map((index) => (
            <option key={index.indexVersionId} value={index.indexVersionId}>
              {new Date(index.createdAt).toLocaleString()} · {index.embeddingModel} ·{" "}
              {index.indexVersionId.slice(0, 8)}
            </option>
          ))}
        </select>
      </div>
      {selected && (
        <dl className="pipeline-settings">
          <div>
            <dt>Embedding</dt>
            <dd>
              {selected.embeddingModel} · {selected.dimensions} dimensions
            </dd>
          </div>
          <div>
            <dt>Chunking</dt>
            <dd>{chunkingSummary(selected.members)}</dd>
          </div>
        </dl>
      )}
    </>
  );
}
