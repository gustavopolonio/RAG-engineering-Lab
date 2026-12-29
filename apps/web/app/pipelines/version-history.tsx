import Link from "next/link";
import { useProjectIndexes } from "../retrieval/use-project-indexes";
import { Facts, PanelHeading } from "../ui/display";
import { formatCount, formatDate, modelLabel } from "../ui/format";
import type { PipelineVersion } from "./types";
import { describeChanges, minimumSimilarity, versionChunking } from "./versions";

export function VersionHistory({
  versions,
  selectedId,
  onSelect,
  projectPath,
  playgroundHref,
  onDuplicate,
}: {
  versions: PipelineVersion[];
  selectedId: string;
  onSelect: (id: string) => void;
  projectPath: string;
  playgroundHref: (versionId: string) => string;
  onDuplicate: (version: PipelineVersion) => void;
}) {
  const selected = versions.find(({ id }) => id === selectedId) ?? versions[0];
  const previous = versions
    .filter(({ version }) => version < selected.version)
    .reduce<PipelineVersion | undefined>(
      (latest, item) => (latest && latest.version > item.version ? latest : item),
      undefined,
    );

  return (
    <div className="columns">
      <div className="table-frame wide">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Version</th>
              <th scope="col">Top K</th>
              <th scope="col">Chunking</th>
              <th scope="col">Generation model</th>
            </tr>
          </thead>
          <tbody>
            {versions.map((version) => (
              <tr key={version.id} className={version === selected ? "selected" : undefined}>
                <th scope="row">
                  <button
                    className="row-button"
                    type="button"
                    aria-pressed={version === selected}
                    onClick={() => onSelect(version.id)}
                  >
                    Version {version.version}
                    <small>{formatDate(version.createdAt)}</small>
                  </button>
                </th>
                <td>{version.configuration.retrieval?.topK ?? "Unavailable"}</td>
                <td>{versionChunking(version.configuration)}</td>
                <td>{modelLabel(version.configuration.generation?.model)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <VersionDetails
        version={selected}
        changes={describeChanges(selected, previous)}
        projectPath={projectPath}
        playgroundHref={playgroundHref(selected.id)}
        onDuplicate={() => onDuplicate(selected)}
      />
    </div>
  );
}

function VersionDetails({
  version,
  changes,
  projectPath,
  playgroundHref,
  onDuplicate,
}: {
  version: PipelineVersion;
  changes: string;
  projectPath: string;
  playgroundHref: string;
  onDuplicate: () => void;
}) {
  const indexes = useProjectIndexes(projectPath);
  const { configuration, indexVersionId } = version;
  const { embedding, generation, prompt, retrieval } = configuration;
  const source = indexVersionId ? indexes.get(indexVersionId) : undefined;

  return (
    <section className="panel" aria-label="Version details">
      <PanelHeading title={`Version ${version.version}`}>
        Published {formatDate(version.createdAt)}
      </PanelHeading>
      <div className="stack">
        <Facts
          items={[
            ["Knowledge base", source?.knowledgeBase ?? (indexVersionId ? "Unavailable" : "None")],
            [
              "Index version",
              !indexVersionId ? (
                "Unbound"
              ) : (
                <span title={indexVersionId}>
                  {source
                    ? `${formatDate(source.index.createdAt)} (${indexVersionId.slice(0, 8)})`
                    : indexVersionId}
                </span>
              ),
            ],
            [
              "Embedding",
              embedding
                ? `${embedding.model}, ${formatCount(embedding.dimensions)} dimensions`
                : "Unavailable",
            ],
            ["Chunking", versionChunking(configuration)],
            ["Top K", retrieval?.topK ?? "Unavailable"],
            ["Minimum similarity", minimumSimilarity(configuration)],
            ["Generation model", modelLabel(generation?.model)],
            [
              "Prompt",
              prompt
                ? `${prompt.customInstructions ? "Custom instructions" : "Default grounding"}, v${prompt.version}`
                : "Unavailable",
            ],
          ]}
        />
        {prompt?.customInstructions && (
          <div>
            <h3 className="hint">Custom instructions</h3>
            <pre className="source-text">{prompt.customInstructions}</pre>
          </div>
        )}
        <p className="inset">{changes}</p>
        {indexVersionId ? (
          <div className="button-row">
            <Link className="button primary" href={playgroundHref}>
              Try in Playground
            </Link>
            <button className="button" type="button" onClick={onDuplicate}>
              Duplicate
            </button>
          </div>
        ) : (
          <p className="notice amber">
            This version has no index, so it can’t be run or duplicated.
          </p>
        )}
      </div>
    </section>
  );
}
