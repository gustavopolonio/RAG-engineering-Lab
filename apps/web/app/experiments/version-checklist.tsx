"use client";

import Link from "next/link";
import { useNestedCollection } from "../knowledge-base/use-api";
import type { Pipeline, PipelineVersion } from "../pipelines/types";
import { versionChunking } from "../pipelines/versions";
import { useProject } from "../shell/project-context";
import { Busy, LoadError } from "../ui/feedback";
import { modelLabel } from "../ui/format";

export function sameVersions(first: string[], second: string[]) {
  return first.length === second.length && first.every((id) => second.includes(id));
}

export function VersionChecklist({
  selectedIds,
  onChange,
}: {
  selectedIds: string[];
  onChange: (ids: string[]) => void;
}) {
  const { apiPath, pagePath } = useProject();
  const { collection, refresh } = useNestedCollection<Pipeline, PipelineVersion>(
    apiPath + "/pipelines",
    "versions",
  );

  if (!collection) return <Busy>Loading pipelines…</Busy>;
  if (collection.error) return <LoadError message={collection.error} retry={refresh} />;
  if (collection.items.length === 0) {
    return (
      <div className="notice">
        <span>Publish pipeline versions first.</span>
        <Link className="text-link" href={pagePath + "/pipelines"}>
          Open pipelines
        </Link>
      </div>
    );
  }

  return collection.items.map(({ parent, items }) => {
    const versions = items.filter(({ indexVersionId }) => indexVersionId !== null);
    return (
      <div className="stack tight" key={parent.id} role="group" aria-label={parent.name}>
        <h3 className="hint">{parent.name}</h3>
        {versions.length === 0 && <p className="muted">No indexed versions.</p>}
        {versions.map(({ id, version, configuration }) => (
          <label className="check boxed" key={id}>
            <input
              type="checkbox"
              checked={selectedIds.includes(id)}
              onChange={(event) =>
                onChange(
                  event.target.checked
                    ? [...selectedIds, id]
                    : selectedIds.filter((value) => value !== id),
                )
              }
            />
            <span>
              <strong>Version {version}</strong>
              <small>
                {modelLabel(configuration.generation?.model)}, Top K{" "}
                {configuration.retrieval?.topK ?? "unavailable"}, {versionChunking(configuration)}
              </small>
            </span>
          </label>
        ))}
      </div>
    );
  });
}
