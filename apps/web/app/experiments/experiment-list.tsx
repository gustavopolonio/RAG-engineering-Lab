"use client";

import Link from "next/link";
import { useState } from "react";
import type { EvaluationRun } from "../evaluation/types";
import { useCollection, useResource } from "../knowledge-base/use-api";
import { Page } from "../shell/page-frame";
import { useProject } from "../shell/project-context";
import { Busy, Chip, EmptyState, LoadError } from "../ui/feedback";
import { formatDate } from "../ui/format";
import { executionStatus, groupExecutions } from "./executions";
import { NewExperimentDialog } from "./new-experiment";
import type { Experiment, SelectedDatasetVersion, SelectedPipelineVersion } from "./types";

export function ExperimentListPage() {
  const { apiPath, pagePath } = useProject();
  const path = apiPath + "/experiments";
  const { collection, refresh } = useCollection<Experiment>(path);
  const [creating, setCreating] = useState(false);
  const experiments = collection?.items ?? [];
  const createButton = (
    <button className="button primary" type="button" onClick={() => setCreating(true)}>
      New experiment
    </button>
  );

  return (
    <Page
      section="Experiments"
      title="Experiments"
      description="Compare pipeline versions on the same test questions."
      actions={createButton}
    >
      {!collection && <Busy>Loading experiments…</Busy>}
      {collection?.error && <LoadError message={collection.error} retry={refresh} />}
      {collection && !collection.error && experiments.length === 0 && (
        <EmptyState title="Create an experiment" action={createButton}>
          Evaluate pipeline versions on the same dataset and compare their results.
        </EmptyState>
      )}
      {experiments.length > 0 && (
        <div className="table-frame">
          <table className="data-table roomy">
            <thead>
              <tr>
                <th scope="col">Experiment</th>
                <th scope="col">Dataset</th>
                <th scope="col">Versions</th>
                <th scope="col">Last run</th>
              </tr>
            </thead>
            <tbody>
              {experiments.map((experiment) => (
                <ExperimentRow
                  key={experiment.id}
                  experiment={experiment}
                  path={path + "/" + encodeURIComponent(experiment.id)}
                  href={`${pagePath}/experiments/${encodeURIComponent(experiment.id)}`}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {creating && (
        <NewExperimentDialog
          path={path}
          onClose={() => setCreating(false)}
          onIncomplete={() => {
            setCreating(false);
            refresh();
          }}
        />
      )}
    </Page>
  );
}

function ExperimentRow({
  experiment,
  path,
  href,
}: {
  experiment: Experiment;
  path: string;
  href: string;
}) {
  const { resource: dataset } = useResource<SelectedDatasetVersion | null>(
    path + "/dataset-version",
  );
  const { resource: pipelines } = useResource<SelectedPipelineVersion[]>(
    path + "/pipeline-versions",
  );
  const { resource: history } = useResource<EvaluationRun[]>(path + "/runs");
  const latest = history?.value && groupExecutions(history.value)[0];
  const status = latest && executionStatus(latest.runs);

  return (
    <tr>
      <th scope="row">
        <Link className="text-link" href={href}>
          {experiment.name}
        </Link>
        {experiment.description && <p className="muted small">{experiment.description}</p>}
      </th>
      <td>
        {!dataset
          ? "…"
          : dataset.error !== undefined
            ? "Unavailable"
            : dataset.value
              ? `${dataset.value.datasetName} v${dataset.value.version}`
              : "Not selected"}
      </td>
      <td>
        {!pipelines ? "…" : pipelines.error !== undefined ? "Unavailable" : pipelines.value.length}
      </td>
      <td>
        {!history ? (
          "…"
        ) : history.error !== undefined ? (
          "Unavailable"
        ) : latest && status ? (
          <>
            <Chip tone={status.tone}>{status.label}</Chip>
            <small>{formatDate(latest.runs[0].startedAt)}</small>
          </>
        ) : (
          <>
            <Chip>Draft</Chip>
            <small>Not run yet</small>
          </>
        )}
      </td>
    </tr>
  );
}
