import type { CaseStatus } from "../evaluation/types";
import { CaseInspection } from "./case-inspection";
import type {
  ComparedCaseResult,
  ComparedCaseSafety,
  ComparedCaseScore,
  ComparedRun,
  ComparedTestCase,
  ExperimentCaseResults,
  ExperimentComparison,
} from "./types";

const percent = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 1 });
const signed = new Intl.NumberFormat("en", { maximumFractionDigits: 1, signDisplay: "exceptZero" });

const caseStatuses: Record<CaseStatus, { label: string; className: string }> = {
  pending: { label: "Pending", className: "processing" },
  running: { label: "Running", className: "processing" },
  completed: { label: "Completed", className: "ready" },
  execution_failed: { label: "Execution failed", className: "failed" },
  not_run: { label: "Not run", className: "" },
};

function CaseScore({
  label,
  metric,
  baseline,
}: {
  label: string;
  metric: ComparedCaseScore;
  baseline?: ComparedCaseScore;
}) {
  const score = metric.score;
  const delta =
    metric.status === "scored" &&
    score !== null &&
    baseline?.status === "scored" &&
    baseline.score !== null
      ? score - baseline.score
      : null;
  return (
    <div className="experiment-case-score">
      <span>{label}</span>
      <div>
        {metric.status === "scorer_failed" ? (
          <strong className="experiment-case-scorer-failed">Scorer failed</strong>
        ) : metric.status === "unscored" || score === null ? (
          <small>Unscored</small>
        ) : (
          <strong>{percent.format(score)}</strong>
        )}
        {delta !== null && delta !== 0 && (
          <span className={`experiment-delta ${delta > 0 ? "better" : "worse"}`}>
            {signed.format(delta * 100)} pp
          </span>
        )}
      </div>
    </div>
  );
}

function SafetyScore({
  metric,
  baseline,
}: {
  metric: ComparedCaseSafety;
  baseline?: ComparedCaseSafety;
}) {
  const changed =
    metric.status === "scored" &&
    baseline?.status === "scored" &&
    metric.violation !== null &&
    baseline.violation !== null &&
    metric.violation !== baseline.violation;
  return (
    <div className="experiment-case-score">
      <span>Safety</span>
      <div>
        {metric.status === "scorer_failed" ? (
          <strong className="experiment-case-scorer-failed">Scorer failed</strong>
        ) : metric.status === "unscored" || metric.violation === null ? (
          <small>Unscored</small>
        ) : (
          <strong className={metric.violation ? "experiment-case-scorer-failed" : undefined}>
            {metric.violation ? "Violation" : "No violation"}
          </strong>
        )}
        {changed && (
          <span className={`experiment-delta ${metric.violation ? "worse" : "better"}`}>
            {metric.violation ? "+1 violation" : "−1 violation"}
          </span>
        )}
      </div>
    </div>
  );
}

function CaseCell({
  onReviewed,
  projectPath,
  run,
  testCase,
  result,
  baseline,
  redacted,
}: {
  onReviewed: () => void;
  projectPath: string;
  run: ComparedRun;
  testCase: ComparedTestCase;
  result: ComparedCaseResult | null | undefined;
  baseline: ComparedCaseResult | null | undefined;
  redacted: boolean;
}) {
  if (!result) return <span className="muted">Unavailable</span>;
  const { label, className } = caseStatuses[result.status];
  const metrics = redacted ? null : result.metrics;
  return (
    <div className="experiment-case-cell">
      <span className={`status ${className}`}>{label}</span>
      {redacted && <small className="muted">Evidence unavailable</small>}
      {!redacted && result.failureCode && (
        <small className="muted">{result.failureCode.replaceAll("_", " ").toLowerCase()}</small>
      )}
      {metrics && (
        <div className="experiment-case-scores">
          <CaseScore
            label="Accuracy"
            metric={metrics.accuracy}
            baseline={baseline?.metrics?.accuracy}
          />
          <CaseScore label="Recall" metric={metrics.recall} baseline={baseline?.metrics?.recall} />
          <CaseScore
            label="Precision"
            metric={metrics.precision}
            baseline={baseline?.metrics?.precision}
          />
          <CaseScore
            label="Faithfulness"
            metric={metrics.faithfulness}
            baseline={baseline?.metrics?.faithfulness}
          />
          <SafetyScore metric={metrics.safety} baseline={baseline?.metrics?.safety} />
        </div>
      )}
      {!redacted && !metrics && result.status === "completed" && (
        <small className="muted">Scores unavailable</small>
      )}
      {!redacted &&
        Object.entries(result.reviewVerdicts).map(([metric, verdict]) => (
          <small key={metric} className="experiment-review-verdict">
            Reviewed {metric} · {verdict}
          </small>
        ))}
      {!redacted && (
        <CaseInspection
          projectPath={projectPath}
          run={run}
          testCase={testCase}
          result={result}
          onReviewed={onReviewed}
        />
      )}
    </div>
  );
}

function CaseColumnHeading({ run, baselineRunId }: { run: ComparedRun; baselineRunId: string }) {
  return (
    <th
      scope="col"
      className={run.runId === baselineRunId ? "experiment-baseline-heading" : undefined}
    >
      <div className="experiment-column-heading">
        <strong>{run.pipelineName}</strong>
        <span>
          Version {run.version} · K = {run.topK}
        </span>
        {run.runId === baselineRunId && <span className="experiment-baseline-label">Baseline</span>}
      </div>
    </th>
  );
}

export function CaseComparisonTable({
  onReviewed,
  projectPath,
  comparison,
  results,
}: {
  onReviewed: () => void;
  projectPath: string;
  comparison: ExperimentComparison;
  results: ExperimentCaseResults;
}) {
  const runsById = new Map(results.runs.map((run) => [run.runId, run]));
  const baselineRedacted =
    !!runsById.get(comparison.baselineRunId)?.redactedAt ||
    !!comparison.runs.find(({ runId }) => runId === comparison.baselineRunId)?.redactedAt;
  return (
    <div
      className="experiment-table-scroll experiment-case-table-scroll"
      tabIndex={0}
      role="region"
      aria-label="Individual test case comparison"
    >
      <table className="experiment-comparison-table experiment-case-table">
        <caption className="sr-only">
          Automated scores, human verdicts and execution statuses for each pipeline run
        </caption>
        <thead>
          <tr>
            <th scope="col">Test case</th>
            {comparison.runs.map((run) => (
              <CaseColumnHeading
                key={run.runId}
                run={run}
                baselineRunId={comparison.baselineRunId}
              />
            ))}
          </tr>
        </thead>
        <tbody>
          {results.cases.map((testCase) => (
            <tr key={testCase.testCaseId}>
              <th scope="row">
                <div className="experiment-case-question">
                  <small>
                    Case {testCase.position + 1}
                    {testCase.category ? ` · ${testCase.category}` : ""}
                  </small>
                  <span>{testCase.question}</span>
                </div>
              </th>
              {comparison.runs.map((run) => (
                <td key={run.runId}>
                  <CaseCell
                    onReviewed={onReviewed}
                    projectPath={projectPath}
                    run={run}
                    testCase={testCase}
                    result={testCase.results[run.runId]}
                    baseline={
                      run.runId === comparison.baselineRunId || baselineRedacted
                        ? null
                        : testCase.results[comparison.baselineRunId]
                    }
                    redacted={!!runsById.get(run.runId)?.redactedAt || !!run.redactedAt}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
