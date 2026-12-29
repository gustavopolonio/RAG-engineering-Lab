"use client";

import { useState } from "react";
import type { EvaluationRun } from "../evaluation/types";
import { requestFile } from "../knowledge-base/api";
import { LoadError } from "../knowledge-base/feedback";
import { useAction, useResource } from "../knowledge-base/use-api";
import { CaseComparisonTable } from "./case-comparison-table";
import { ComparisonTable } from "./comparison-table";
import type { ExperimentCaseResults, ExperimentComparison } from "./types";

function ExportControls({ path, comparison }: { path: string; comparison: ExperimentComparison }) {
  const action = useAction();

  function download(format: "json" | "csv") {
    void action.run(format, async () => {
      const params = new URLSearchParams({ format, baselineRunId: comparison.baselineRunId });
      const file = await requestFile(`${path}/export?${params}`);
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = `experiment-${comparison.experimentExecutionId}.${format}`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      return `${format.toUpperCase()} download started.`;
    });
  }

  return (
    <div className="button-row" role="group" aria-label="Export this execution">
      {(["json", "csv"] as const).map((format) => (
        <button
          type="button"
          key={format}
          className="button"
          disabled={!!action.pending}
          onClick={() => download(format)}
        >
          {action.pending === format ? "Preparing…" : `Export ${format.toUpperCase()}`}
        </button>
      ))}
    </div>
  );
}

export function ComparisonPanel({
  projectPath,
  path,
  runs,
}: {
  projectPath: string;
  path: string;
  runs: EvaluationRun[];
}) {
  const [baselineId, setBaselineId] = useState(runs[0]?.runId ?? "");
  const baselineRunId =
    runs.find(({ runId }) => runId === baselineId)?.runId ?? runs[0]?.runId ?? "";
  const { resource, refresh } = useResource<ExperimentComparison>(
    path + "/comparison?baselineRunId=" + encodeURIComponent(baselineRunId),
  );
  const { resource: cases, refresh: refreshCases } = useResource<ExperimentCaseResults>(
    path + "/cases",
  );
  const data = resource?.value;
  const comparison = data && {
    ...data,
    runs: [...data.runs].sort((first, second) => {
      const firstIsBaseline = first.runId === data.baselineRunId;
      const secondIsBaseline = second.runId === data.baselineRunId;
      return (
        Number(secondIsBaseline) - Number(firstIsBaseline) ||
        first.pipelineName.localeCompare(second.pipelineName) ||
        first.version - second.version
      );
    }),
  };

  function refreshComparison() {
    refresh();
    refreshCases();
  }

  return (
    <div className="experiment-comparison">
      <div className="section-heading">
        <h3>Compare pipeline runs</h3>
        <button className="text-button" type="button" onClick={refreshComparison}>
          Refresh comparison
        </button>
      </div>
      {resource?.error && <LoadError message={resource.error} retry={refresh} />}
      {!resource && (
        <p className="muted" role="status">
          Loading comparison…
        </p>
      )}
      {comparison && (
        <>
          <ExportControls path={path} comparison={comparison} />
          <dl className="pipeline-settings">
            <div>
              <dt>Judge model</dt>
              <dd>{comparison.runs[0]?.judgeModel ?? "Unavailable"}</dd>
            </div>
            <div>
              <dt>Concurrent cases</dt>
              <dd>{comparison.runs[0]?.concurrency ?? "Unavailable"}</dd>
            </div>
          </dl>
          <p className="muted">
            Signed differences are relative to the baseline. Latency uses completed cases with
            measured pipeline execution time. P50 is the median and P95 reflects slower responses.
          </p>
          <p className="muted">
            Human-reviewed scores use saved corrections and keep the original scores for other
            cases. Review coverage counts only scored LLM judgments.
          </p>
          <ComparisonTable comparison={comparison} onBaselineChange={setBaselineId} />
          <section
            className="experiment-case-comparison"
            aria-labelledby="experiment-case-comparison-heading"
          >
            <div className="section-heading">
              <h3 id="experiment-case-comparison-heading">Individual test case results</h3>
              {cases?.value && <span className="muted">{cases.value.cases.length} cases</span>}
            </div>
            {cases?.error && <LoadError message={cases.error} retry={refreshCases} />}
            {!cases && (
              <p className="muted" role="status">
                Loading test case results…
              </p>
            )}
            {cases?.value && (
              <CaseComparisonTable
                projectPath={projectPath}
                comparison={comparison}
                results={cases.value}
                onReviewed={refreshComparison}
              />
            )}
          </section>
        </>
      )}
    </div>
  );
}
