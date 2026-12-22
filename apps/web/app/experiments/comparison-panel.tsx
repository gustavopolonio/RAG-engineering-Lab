"use client";

import { useState } from "react";
import type { EvaluationRun } from "../evaluation/types";
import { LoadError } from "../knowledge-base/feedback";
import { useResource } from "../knowledge-base/use-api";
import { ComparisonTable } from "./comparison-table";
import type { ExperimentComparison } from "./types";

export function ComparisonPanel({ path, runs }: { path: string; runs: EvaluationRun[] }) {
  const [baselineId, setBaselineId] = useState(runs[0]?.runId ?? "");
  const baselineRunId =
    runs.find(({ runId }) => runId === baselineId)?.runId ?? runs[0]?.runId ?? "";
  const { resource, refresh } = useResource<ExperimentComparison>(
    path + "/comparison?baselineRunId=" + encodeURIComponent(baselineRunId),
  );
  const comparison = resource?.value;

  return (
    <div className="experiment-comparison">
      <div className="section-heading">
        <h3>Compare pipeline runs</h3>
        <button className="text-button" type="button" onClick={refresh}>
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
            Signed differences are relative to the baseline. Average latency uses successful cases
            with measured pipeline execution time.
          </p>
          <ComparisonTable comparison={comparison} onBaselineChange={setBaselineId} />
        </>
      )}
    </div>
  );
}
