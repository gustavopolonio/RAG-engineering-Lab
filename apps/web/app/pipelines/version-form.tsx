"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { jsonRequest, request, type KnowledgeBase } from "../knowledge-base/api";
import { useAction, useCollection } from "../knowledge-base/use-api";
import type { IndexVersion } from "../retrieval/types";
import { Facts, PanelHeading } from "../ui/display";
import { Busy, LoadError } from "../ui/feedback";
import { formatCount, formatDate, modelLabel, textModels } from "../ui/format";
import type { PipelineVersion } from "./types";
import { chunkingSummary } from "./versions";

export function VersionForm({
  projectPath,
  pagePath,
  versionsPath,
  nextVersion,
  onPublished,
  onCancel,
}: {
  projectPath: string;
  pagePath: string;
  versionsPath: string;
  nextVersion?: number;
  onPublished: (version: PipelineVersion) => void;
  onCancel: () => void;
}) {
  const knowledgeBasesPath = projectPath + "/knowledge-bases";
  const { collection, refresh } = useCollection<KnowledgeBase>(knowledgeBasesPath);
  const [baseId, setBaseId] = useState("");
  const [index, setIndex] = useState<IndexVersion>();
  const action = useAction();
  const bases = collection?.items ?? [];
  const base = bases.find(({ id }) => id === baseId) ?? bases[0];
  const retrievalHref =
    pagePath + "/retrieval" + (base ? "?kb=" + encodeURIComponent(base.id) : "");

  function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!index || collection?.error) return;
    const form = new FormData(event.currentTarget);
    const minSimilarity = String(form.get("minSimilarity") ?? "");
    const promptInstructions = String(form.get("promptInstructions") ?? "");
    void action.run("publish", async () => {
      const version = await request<PipelineVersion>(
        versionsPath,
        jsonRequest("POST", {
          indexVersionId: index.indexVersionId,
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
    <div className="columns">
      <form className="panel wide" onSubmit={publish}>
        <PanelHeading title="New version">Publish the settings you want to test.</PanelHeading>
        <fieldset className="stack" disabled={!!action.pending}>
          <h3>Retrieval</h3>
          {!collection && <Busy>Loading knowledge bases…</Busy>}
          {collection?.error && <LoadError message={collection.error} retry={refresh} />}
          {collection && !collection.error && !base && (
            <div className="notice">
              <span>Create a knowledge base and publish an index to continue.</span>
              <Link className="text-link" href={pagePath + "/knowledge-bases"}>
                Open knowledge bases
              </Link>
            </div>
          )}
          <div className="two-columns large">
            {base && !collection?.error && (
              <>
                <label className="field">
                  <span>Knowledge base</span>
                  <select
                    value={base.id}
                    onChange={(event) => {
                      setBaseId(event.target.value);
                      setIndex(undefined);
                    }}
                  >
                    {bases.map(({ id, name }) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                <IndexPicker
                  key={base.id}
                  path={knowledgeBasesPath + "/" + encodeURIComponent(base.id) + "/index-versions"}
                  retrievalHref={retrievalHref}
                  selectedId={index?.indexVersionId ?? ""}
                  onSelect={setIndex}
                />
              </>
            )}
            <label className="field">
              <span>Top K</span>
              <input name="topK" type="number" min={1} max={50} defaultValue={5} required />
              <small>Passages retrieved for each question, 1 to 50.</small>
            </label>
            <label className="field">
              <span>Minimum similarity</span>
              <input
                name="minSimilarity"
                type="number"
                min={-1}
                max={1}
                step="any"
                placeholder="No cutoff"
              />
              <small>Drops passages below this score.</small>
            </label>
          </div>
          <hr className="divider" />
          <h3>Generation</h3>
          <label className="field">
            <span>Generation model</span>
            <select name="generationModel" defaultValue={textModels[0]}>
              {textModels.map((model) => (
                <option key={model} value={model}>
                  {modelLabel(model)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Custom prompt instructions</span>
            <textarea
              name="promptInstructions"
              rows={4}
              maxLength={4000}
              placeholder="Use the default prompt"
            />
            <small>Up to 4,000 characters.</small>
          </label>
          <div className="button-row">
            <button
              className="button primary"
              type="submit"
              disabled={!index || !!collection?.error}
            >
              {action.pending ? "Publishing…" : `Publish version ${nextVersion ?? ""}`.trim()}
            </button>
            <button className="button" type="button" onClick={onCancel}>
              Cancel
            </button>
          </div>
        </fieldset>
      </form>
      <section className="panel" aria-label="Index settings">
        <PanelHeading title="From the selected index">
          These settings come with the index.
        </PanelHeading>
        <div className="stack">
          {index ? (
            <Facts
              items={[
                ["Embedding", index.embeddingModel],
                ["Dimensions", formatCount(index.dimensions)],
                ["Chunking", chunkingSummary(index.members)],
                ["Sources", index.members.length],
              ]}
            />
          ) : (
            <p>Select an index to see them.</p>
          )}
          <p className="muted">
            To use other chunk sizes,{" "}
            <Link className="text-link" href={retrievalHref}>
              publish a new index
            </Link>{" "}
            first.
          </p>
        </div>
      </section>
    </div>
  );
}

function IndexPicker({
  path,
  retrievalHref,
  selectedId,
  onSelect,
}: {
  path: string;
  retrievalHref: string;
  selectedId: string;
  onSelect: (index?: IndexVersion) => void;
}) {
  const { collection, refresh } = useCollection<IndexVersion>(path);
  const indexes = collection?.items.filter(({ unavailable }) => !unavailable) ?? [];

  if (!collection) return <Busy>Loading indexes…</Busy>;
  if (collection.error) {
    return (
      <LoadError
        message={collection.error}
        retry={() => {
          onSelect(undefined);
          refresh();
        }}
      />
    );
  }
  if (indexes.length === 0) {
    return (
      <div className="notice">
        <span>This knowledge base has no searchable index.</span>
        <Link className="text-link" href={retrievalHref}>
          Publish one in Retrieval
        </Link>
      </div>
    );
  }
  return (
    <label className="field">
      <span>Index version</span>
      <select
        value={selectedId}
        required
        onChange={(event) =>
          onSelect(indexes.find(({ indexVersionId }) => indexVersionId === event.target.value))
        }
      >
        <option value="">Select an index</option>
        {indexes.map((index) => (
          <option key={index.indexVersionId} value={index.indexVersionId}>
            {formatDate(index.createdAt)}, {index.embeddingModel},{" "}
            {index.indexVersionId.slice(0, 8)}
          </option>
        ))}
      </select>
    </label>
  );
}
