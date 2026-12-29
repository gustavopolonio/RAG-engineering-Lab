import type {
  CaseResult,
  CaseStatus,
  EvaluationDetail,
  EvaluationRun,
  Review,
  ReviewMetric,
} from "../evaluation/types";
import type { PipelineVersion } from "../pipelines/types";

export type Experiment = {
  id: string;
  name: string;
  description: string | null;
  datasetVersionId: string | null;
  datasetVersionLockedAt: string | null;
};

export type SelectedDatasetVersion = {
  datasetVersionId: string;
  datasetId: string;
  datasetName: string;
  version: number;
};

export type SelectedPipelineVersion = {
  pipelineVersionId: string;
  pipelineId: string;
  pipelineName: string;
  version: number;
  indexVersionId: string | null;
  configuration: PipelineVersion["configuration"];
};

export type ExperimentExecution = {
  experimentId: string;
  experimentExecutionId: string;
  datasetVersionId: string;
  runs: EvaluationRun[];
};

export type ComparisonSummary = NonNullable<EvaluationDetail["summary"]>;

export type ComparisonDelta = {
  accuracy: number | null;
  recall: number | null;
  precision: number | null;
  faithfulness: number | null;
  safetyViolationRate: number | null;
  reviewed: {
    accuracy: number | null;
    faithfulness: number | null;
    safetyViolationRate: number | null;
  };
  errorRate: number | null;
  averagePipelineLatencyMs: number | null;
  p50PipelineLatencyMs: number | null;
  p95PipelineLatencyMs: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  estimatedCostUsd: number | null;
  pipelineEstimatedCostUsd: number | null;
  judgeEstimatedCostUsd: number | null;
};

export type ComparedRun = EvaluationRun & {
  pipelineName: string;
  version: number;
  configuration: PipelineVersion["configuration"];
  changedConfigurationSections: string[] | null;
  summary: EvaluationDetail["summary"];
  deltaFromBaseline: ComparisonDelta | null;
};

export type ExperimentComparison = Omit<ExperimentExecution, "runs"> & {
  baselineRunId: string;
  runs: ComparedRun[];
};

type CaseMetrics = NonNullable<CaseResult["metrics"]>;
export type ComparedCaseScore = Pick<CaseMetrics["accuracy"], "status" | "score">;
export type ComparedCaseSafety = Pick<CaseMetrics["safety"], "status" | "violation">;
export type ComparedCaseResult = {
  reviewVerdicts: Partial<Record<ReviewMetric, Review["verdict"]>>;
  resultId: string;
  pipelineRunId: string | null;
  status: CaseStatus;
  failureCode: string | null;
  metrics: {
    accuracy: ComparedCaseScore;
    recall: ComparedCaseScore;
    precision: ComparedCaseScore;
    faithfulness: ComparedCaseScore;
    safety: ComparedCaseSafety;
  } | null;
};

export type ComparedTestCase = {
  testCaseId: string;
  caseId: string;
  position: number;
  question: string;
  category: string | null;
  results: Record<string, ComparedCaseResult | null>;
};

export type ExperimentCaseResults = ExperimentExecution & { cases: ComparedTestCase[] };
