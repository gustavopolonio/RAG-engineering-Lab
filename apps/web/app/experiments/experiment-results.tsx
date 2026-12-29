"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { readRunOptions, RunOptions } from "../evaluation/run-options";
import { useResource } from "../knowledge-base/use-api";
import { Page } from "../shell/page-frame";
import { useProject } from "../shell/project-context";
import { Dialog } from "../ui/dialog";
import { Facts, Segments, Tabs } from "../ui/display";
import { Busy, LoadError } from "../ui/feedback";
import { CaseComparison, type CaseFilter } from "./case-comparison";
import { ComparisonConfiguration } from "./comparison-configuration";
import { ComparisonOverview } from "./comparison-overview";
import { labelRuns } from "./comparison-runs";
import { executionLabel, type Execution } from "./executions";
import type { ExperimentState } from "./experiment-page";
import { savedSelection } from "./experiment-setup";
import { ExportMenu } from "./export-menu";
import type { ExperimentCaseResults, ExperimentComparison, SelectedPipelineVersion } from "./types";
import { sameVersions, VersionChecklist } from "./version-checklist";

type View = "overview" | "cases" | "configuration";

export function ExperimentResults({
  state,
  executions,
  execution,
  onSelect,
  problems,
}: {
  state: ExperimentState;
  executions: Execution[];
  execution: Execution;
  onSelect: (executionId: string) => void;
  problems: ReactNode;
}) {
  const { pagePath } = useProject();
  const { dataset, experiment, pending, pipelines, running } = state;
  const [view, setView] = useState<View>("overview");
  const [dialog, setDialog] = useState<"run" | "versions">();
  const executionPath = state.path + "/executions/" + encodeURIComponent(execution.id);

  return (
    <Page
      parent={{ label: "Experiments", href: pagePath + "/experiments" }}
      section={experiment.name}
      title={experiment.name}
      description={experiment.description}
      actions={
        <>
          <select
            className="picker"
            aria-label="Execution"
            value={execution.id}
            onChange={(event) => onSelect(event.target.value)}
          >
            {executions.map((item) => (
              <option key={item.id} value={item.id}>
                {executionLabel(item)}
              </option>
            ))}
          </select>
          <button
            className="button primary"
            type="button"
            disabled={running || !!pending}
            onClick={() => setDialog("run")}
          >
            {running ? "Evaluating…" : "Run comparison"}
          </button>
        </>
      }
      tabs={
        <Tabs<View>
          label="Experiment views"
          choices={[
            { id: "overview", label: "Overview" },
            { id: "cases", label: "Test cases" },
            { id: "configuration", label: "Configuration" },
          ]}
          value={view}
          onChange={setView}
        />
      }
    >
      {problems}
      {running && <Busy>Evaluating pipeline versions. This can take several minutes.</Busy>}
      <Comparison
        key={execution.id}
        path={executionPath}
        execution={execution}
        view={view}
        setView={setView}
        datasetLabel={dataset ? `${dataset.datasetName}, version ${dataset.version}` : undefined}
        onRefresh={state.refreshHistory}
        onChangeVersions={pipelines && !running ? () => setDialog("versions") : undefined}
      />
      {dialog === "run" && (
        <RunDialog
          state={state}
          onChangeVersions={() => setDialog("versions")}
          onClose={() => setDialog(undefined)}
        />
      )}
      {dialog === "versions" && pipelines && (
        <VersionsDialog
          selected={pipelines}
          pending={!!pending}
          onSave={(ids) => state.savePipelines(ids, () => setDialog(undefined))}
          onClose={() => setDialog(undefined)}
        />
      )}
    </Page>
  );
}

/** Keeps the last loaded value on screen while a newer one loads. */
function useLatestResource<T>(path: string) {
  const { resource, refresh } = useResource<T>(path);
  const [latest, setLatest] = useState<T>();
  if (resource?.value !== undefined && resource.value !== latest) setLatest(resource.value);
  return { value: resource?.value ?? latest, error: resource?.error, refresh };
}

function Comparison({
  path,
  execution,
  view,
  setView,
  datasetLabel,
  onRefresh,
  onChangeVersions,
}: {
  path: string;
  execution: Execution;
  view: View;
  setView: (view: View) => void;
  datasetLabel?: string;
  onRefresh: () => void;
  onChangeVersions?: () => void;
}) {
  const [baselineId, setBaselineId] = useState(execution.runs[0].runId);
  const [reviewed, setReviewed] = useState(false);
  const [filter, setFilter] = useState<CaseFilter>("all");
  const [selectedCaseId, setSelectedCaseId] = useState("");
  const comparison = useLatestResource<ExperimentComparison>(
    path + "/comparison?baselineRunId=" + encodeURIComponent(baselineId),
  );
  const cases = useLatestResource<ExperimentCaseResults>(path + "/cases");

  function refresh() {
    comparison.refresh();
    cases.refresh();
  }

  const errors = (
    <>
      {comparison.error !== undefined && (
        <LoadError message={comparison.error} retry={comparison.refresh} />
      )}
      {cases.error !== undefined && <LoadError message={cases.error} retry={cases.refresh} />}
    </>
  );
  if (!comparison.value) {
    return (
      <>
        {errors}
        {comparison.error === undefined && <Busy>Loading comparison…</Busy>}
      </>
    );
  }

  const runs = labelRuns(comparison.value, cases.value);
  const baseline = runs.find(({ isBaseline }) => isBaseline) ?? runs[0];
  const redacted = runs.filter((run) => run.redacted).length;

  return (
    <>
      {errors}
      <div className="split-row">
        <div className="button-row">
          <span className="muted">Baseline</span>
          <Segments
            label="Baseline run"
            choices={runs.map((run) => ({
              id: run.runId,
              label: (
                <span className="run-name">
                  <span className="dot" style={run.style} />
                  {run.name}
                </span>
              ),
            }))}
            value={baselineId}
            onChange={setBaselineId}
          />
        </div>
        <div className="button-row">
          {view !== "configuration" && (
            <Segments
              label="Score source"
              choices={[
                { id: "automated", label: "Automated scores" },
                { id: "reviewed", label: "Human-reviewed" },
              ]}
              value={reviewed ? "reviewed" : "automated"}
              onChange={(value) => setReviewed(value === "reviewed")}
            />
          )}
          <button
            className="button"
            type="button"
            onClick={() => {
              onRefresh();
              refresh();
            }}
          >
            Refresh
          </button>
          <ExportMenu path={path} executionId={execution.id} baselineRunId={baselineId} />
        </div>
      </div>
      {redacted > 0 && (
        <p className="notice amber">
          Source content was deleted after this execution. The saved answers, evidence and scores of{" "}
          {redacted === runs.length ? "these runs" : `${redacted} of ${runs.length} runs`} are
          unavailable. Their settings are still in Configuration.
        </p>
      )}
      {view === "overview" && (
        <ComparisonOverview
          runs={runs}
          baseline={baseline}
          reviewed={reviewed}
          cases={cases.value?.cases}
          onOpenCases={(nextFilter, caseId = "") => {
            setFilter(nextFilter);
            setSelectedCaseId(caseId);
            setView("cases");
          }}
        />
      )}
      {view === "cases" &&
        (cases.value ? (
          <CaseComparison
            runs={runs}
            baseline={baseline}
            reviewed={reviewed}
            cases={cases.value.cases}
            filter={filter}
            onFilter={setFilter}
            selectedId={selectedCaseId}
            onSelect={setSelectedCaseId}
            onReviewed={refresh}
          />
        ) : (
          cases.error === undefined && <Busy>Loading test case results…</Busy>
        ))}
      {view === "configuration" && (
        <ComparisonConfiguration
          runs={runs}
          baseline={baseline}
          dataset={datasetLabel}
          caseCount={cases.value?.cases.length}
          onChangeVersions={onChangeVersions}
        />
      )}
    </>
  );
}

function RunDialog({
  state,
  onChangeVersions,
  onClose,
}: {
  state: ExperimentState;
  onChangeVersions: () => void;
  onClose: () => void;
}) {
  const { dataset, pipelines } = state;
  const canExecute = !!dataset && !!pipelines?.length && !state.running && !state.pending;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canExecute) return;
    state.execute(readRunOptions(new FormData(event.currentTarget)));
    onClose();
  }

  return (
    <Dialog
      title="Run comparison"
      description="Runs every test case on each selected version and adds a new execution. It can take several minutes."
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <button className="button" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="button primary" type="submit" disabled={!canExecute}>
            Run comparison
          </button>
        </>
      }
    >
      <div className="stack">
        <div className="inset stack tight">
          <Facts layout="single" items={savedSelection(dataset, pipelines)} />
          <div>
            <button className="text-button" type="button" onClick={onChangeVersions}>
              Change pipeline versions
            </button>
          </div>
        </div>
        <RunOptions />
      </div>
    </Dialog>
  );
}

function VersionsDialog({
  selected,
  pending,
  onSave,
  onClose,
}: {
  selected: SelectedPipelineVersion[];
  pending: boolean;
  onSave: (ids: string[]) => void;
  onClose: () => void;
}) {
  const savedIds = selected.map(({ pipelineVersionId }) => pipelineVersionId);
  const [draftIds, setDraftIds] = useState(savedIds);

  return (
    <Dialog
      title="Pipeline versions"
      description="The next run compares the versions you save here. Past results stay as they are."
      locked={pending}
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        onSave(draftIds);
      }}
      footer={
        <>
          <button className="button" type="button" disabled={pending} onClick={onClose}>
            Cancel
          </button>
          <button
            className="button primary"
            type="submit"
            disabled={pending || sameVersions(draftIds, savedIds)}
          >
            {pending ? "Saving…" : "Save pipeline selection"}
          </button>
        </>
      }
    >
      <fieldset className="stack" disabled={pending}>
        <VersionChecklist selectedIds={draftIds} onChange={setDraftIds} />
      </fieldset>
    </Dialog>
  );
}
