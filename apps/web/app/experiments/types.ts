import type { EvaluationDetail, EvaluationRun } from "../evaluation/types";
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
  averagePipelineLatencyMs: number | null;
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
