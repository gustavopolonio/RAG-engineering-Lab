import { LoadError } from "../knowledge-base/feedback";
import type { ChunkingOptions, PipelineVersion } from "./types";

export function chunkingSummary(settings: ChunkingOptions[]) {
  const pairs = settings.map(
    ({ sizeTokens, overlapTokens }) => `${sizeTokens} tokens, ${overlapTokens} overlap`,
  );
  return [...new Set(pairs)].join(" · ") || "Unavailable";
}

export function VersionHistory({
  versions,
  selectedId,
  onSelect,
  loading,
  error,
  retry,
}: {
  versions: PipelineVersion[];
  selectedId: string;
  onSelect: (id: string) => void;
  loading: boolean;
  error?: string;
  retry: () => void;
}) {
  const selected = versions.find(({ id }) => id === selectedId) ?? versions[0];

  return (
    <section className="retrieval-card pipeline-card" aria-labelledby="pipeline-history-heading">
      <h3 id="pipeline-history-heading">Published versions</h3>
      {error && <LoadError message={error} retry={retry} />}
      {loading && !selected && <p role="status">Loading versions…</p>}
      {!loading && !error && !selected && <p className="muted">No versions published yet.</p>}
      {selected && (
        <>
          <div className="retrieval-field">
            <label htmlFor="pipeline-version">Version</label>
            <select
              id="pipeline-version"
              value={selected.id}
              onChange={(event) => onSelect(event.target.value)}
            >
              {versions.map(({ id, version, createdAt }) => (
                <option key={id} value={id}>
                  Version {version} · {new Date(createdAt).toLocaleString()}
                </option>
              ))}
            </select>
          </div>
          <VersionDetails version={selected} />
        </>
      )}
    </section>
  );
}

function VersionDetails({ version }: { version: PipelineVersion }) {
  const { embedding, chunking, generation, prompt, retrieval } = version.configuration;
  return (
    <>
      <dl className="pipeline-settings">
        <div>
          <dt>Index version</dt>
          <dd>{version.indexVersionId ?? "Unbound"}</dd>
        </div>
        {embedding && (
          <div>
            <dt>Embedding</dt>
            <dd>
              {embedding.model} · {embedding.dimensions} dimensions
            </dd>
          </div>
        )}
        {chunking && (
          <div>
            <dt>Chunking</dt>
            <dd>{chunkingSummary("variants" in chunking ? chunking.variants : [chunking])}</dd>
          </div>
        )}
        {generation && (
          <div>
            <dt>Generation model</dt>
            <dd>{generation.model}</dd>
          </div>
        )}
        {retrieval && (
          <div>
            <dt>Top K</dt>
            <dd>{retrieval.topK}</dd>
          </div>
        )}
        {retrieval && (
          <div>
            <dt>Minimum similarity</dt>
            <dd>{retrieval.minSimilarity ?? "No cutoff"}</dd>
          </div>
        )}
        {prompt && (
          <div>
            <dt>Prompt</dt>
            <dd>
              {prompt.customInstructions ? "Custom instructions" : "Default grounding instructions"}{" "}
              · v{prompt.version}
            </dd>
          </div>
        )}
      </dl>
      {prompt?.customInstructions && <pre className="source-text">{prompt.customInstructions}</pre>}
    </>
  );
}
