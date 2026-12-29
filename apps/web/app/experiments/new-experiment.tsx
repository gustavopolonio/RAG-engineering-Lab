"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { readRunOptions, RunOptions } from "../evaluation/run-options";
import type { DatasetVersion, EvaluationDataset } from "../evaluation/types";
import { jsonRequest, request } from "../knowledge-base/api";
import { messageFor, useAction, useNestedCollection } from "../knowledge-base/use-api";
import { useProject } from "../shell/project-context";
import { Dialog } from "../ui/dialog";
import { Busy, LoadError } from "../ui/feedback";
import { queueRun } from "./queued-run";
import type { Experiment } from "./types";
import { VersionChecklist } from "./version-checklist";

export function NewExperimentDialog({
  path,
  onClose,
  onIncomplete,
}: {
  path: string;
  onClose: () => void;
  onIncomplete: () => void;
}) {
  const { apiPath, pagePath } = useProject();
  const { collection: datasets, refresh } = useNestedCollection<EvaluationDataset, DatasetVersion>(
    apiPath + "/evaluation-datasets",
    "versions",
  );
  const [datasetVersionId, setDatasetVersionId] = useState("");
  const [versionIds, setVersionIds] = useState<string[]>([]);
  const [error, setError] = useState("");
  const action = useAction();
  const router = useRouter();
  const options = (datasets?.items ?? []).flatMap(({ parent, items }) =>
    items.map(({ id, version }) => ({ id, label: `${parent.name}, version ${version}` })),
  );
  const pending = !!action.pending;

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    const name = String(form.get("name") ?? "").trim();
    const description = String(form.get("description") ?? "").trim();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const running = submitter instanceof HTMLButtonElement && submitter.value === "run" && canRun;
    if (!name) {
      setError("Enter a name.");
      element.querySelector<HTMLInputElement>("[name=name]")?.focus();
      return;
    }
    void action.run("create", async () => {
      const experiment = await request<Experiment>(
        path,
        jsonRequest("POST", { name, description: description || null }),
      );
      const experimentPath = path + "/" + encodeURIComponent(experiment.id);
      try {
        if (datasetVersionId) {
          await request(
            experimentPath + "/dataset-version",
            jsonRequest("PUT", { datasetVersionId }),
          );
        }
        if (versionIds.length) {
          await request(
            experimentPath + "/pipeline-versions",
            jsonRequest("PUT", { pipelineVersionIds: versionIds }),
          );
        }
      } catch (failure) {
        onIncomplete();
        throw new Error(
          `The experiment was created, but its settings were not saved. ${messageFor(failure)}`,
          { cause: failure },
        );
      }
      if (running) queueRun(experiment.id, readRunOptions(form));
      router.push(`${pagePath}/experiments/${encodeURIComponent(experiment.id)}`);
      return "Experiment created.";
    });
  }

  const canRun = !!datasetVersionId && versionIds.length > 0;

  return (
    <Dialog
      title="New experiment"
      description="The dataset version is locked after the first run, so results stay comparable."
      size="large"
      locked={pending}
      onClose={onClose}
      onSubmit={create}
      footer={
        <>
          <button className="button" type="button" disabled={pending} onClick={onClose}>
            Cancel
          </button>
          <button className="button" type="submit" value="create" disabled={pending}>
            Create without running
          </button>
          <button
            className="button primary"
            type="submit"
            value="run"
            disabled={pending || !canRun}
          >
            {pending ? "Creating…" : "Create and run"}
          </button>
        </>
      }
    >
      <fieldset className="two-columns large" disabled={pending}>
        <div className="stack">
          <label className="field">
            <span>Experiment name</span>
            <input
              name="name"
              data-autofocus
              autoComplete="off"
              placeholder="Compare Top K"
              aria-invalid={!!error}
              onChange={() => setError("")}
            />
            {error && (
              <span className="field-error" role="alert">
                {error}
              </span>
            )}
          </label>
          <label className="field">
            <span>Hypothesis (optional)</span>
            <textarea name="description" rows={3} placeholder="Increasing Top K improves recall" />
          </label>
          {!datasets && <Busy>Loading datasets…</Busy>}
          {datasets?.error && <LoadError message={datasets.error} retry={refresh} />}
          {datasets && !datasets.error && options.length === 0 && (
            <div className="notice">
              <span>Publish an evaluation dataset version first.</span>
              <Link className="text-link" href={pagePath + "/datasets"}>
                Open evaluation datasets
              </Link>
            </div>
          )}
          {options.length > 0 && (
            <label className="field">
              <span>Dataset version</span>
              <select
                value={datasetVersionId}
                onChange={(event) => setDatasetVersionId(event.target.value)}
              >
                <option value="">Choose a version</option>
                {options.map(({ id, label }) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <RunOptions />
        </div>
        <div className="stack">
          <h3>Pipeline versions to compare</h3>
          <VersionChecklist selectedIds={versionIds} onChange={setVersionIds} />
        </div>
      </fieldset>
    </Dialog>
  );
}
