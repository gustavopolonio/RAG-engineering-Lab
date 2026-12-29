import type { Citation } from "../pipelines/types";

export type EvaluationDataset = { id: string; name: string };
export type DatasetVersion = { id: string; datasetId: string; version: number; createdAt: string };
export type Outcome = "answered" | "insufficient_evidence";

export type ScoringConfig =
  | { method: "deterministic"; rule: "exact_match"; caseSensitive: boolean }
  | { method: "deterministic"; rule: "outcome_match" }
  | { method: "llm_judge"; rubric: string };

export type CaseInput = {
  caseId?: string;
  question: string;
  expectedAnswer: string | null;
  expectedOutcome: Outcome | null;
  expectedRelevantSourceIds: string[] | null;
  category: string | null;
  tags: string[];
  scoringConfig: ScoringConfig | null;
  safetyConstraint: string | null;
};

export type TestCase = CaseInput & { id: string; caseId: string; position: number };
export type CaseDraft = CaseInput & { draftKey: string };

export type EvaluationSource = {
  id: string;
  filename: string;
  version: number;
  knowledgeBase: string;
};

export type CaseStatus = "pending" | "running" | "completed" | "execution_failed" | "not_run";

type Metric = {
  method: "llm_judge" | "deterministic" | null;
  status: "scored" | "unscored" | "scorer_failed";
  rationale: string;
  code?: string;
};
type Score = Metric & { score: number | null };
type Safety = Metric & { violation: boolean | null };

type Cost = { amount: number; currency: string } | null;
type Usage = {
  inputTokens: number | null;
  outputTokens: number | null;
  estimatedCost: Cost;
  providerLatencyMs: number | null;
};

export type EvaluationRun = {
  runId: string;
  experimentId: string | null;
  experimentExecutionId: string | null;
  datasetId: string;
  datasetVersionId: string;
  pipelineId: string;
  pipelineVersionId: string;
  indexVersionId: string;
  topK: number;
  judgeModel: string;
  concurrency: number;
  status: "running" | "completed" | "failed";
  failureCode: string | null;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  redactedAt: string | null;
};

export type ReviewMetric = "accuracy" | "faithfulness" | "safety";
export type Review = { verdict: "pass" | "fail"; reason: string; updatedAt: string };

export type CaseResult = {
  reviews: Partial<Record<ReviewMetric, Review>>;
  id: string;
  testCaseId: string;
  caseId: string;
  pipelineRunId: string | null;
  status: CaseStatus;
  failureCode: string | null;
  generation: {
    answer: string;
    status: Outcome;
    citations: Citation[];
  } | null;
  metrics: {
    accuracy: Score;
    recall: Score;
    precision: Score;
    faithfulness: Score & { evidence?: { sourceId: string }[] };
    safety: Safety;
  } | null;
  telemetry: {
    pipeline: { latencyMs: number | null; totals: Usage };
    judges: { totals: Usage };
    totalEstimatedCost: Cost;
  } | null;
};

type Coverage = { coverage: number | null };
type ReviewCoverage = {
  eligibleCases: number;
  reviewedCases: number;
  reviewCoverage: number | null;
};

export type EvaluationDetail = EvaluationRun & {
  cases: CaseResult[];
  summary: {
    totalCases: number;
    completedCases: number;
    failedCases: number;
    notRunCases: number;
    errorRate: Coverage & { rate: number | null; attemptedCases: number };
    scorerFailures: number;
    accuracy: Coverage & { accuracy: number | null };
    recall: Coverage & { recall: number | null; topK: number };
    precision: Coverage & { precision: number | null; topK: number };
    faithfulness: Coverage & { faithfulness: number | null };
    safety: Coverage & { violationRate: number | null };
    reviewed: {
      accuracy: ReviewCoverage & { accuracy: number | null };
      faithfulness: ReviewCoverage & { faithfulness: number | null };
      safety: ReviewCoverage & { violationRate: number | null };
    };
    pipelineLatency: Coverage & {
      averageMs: number | null;
      p50Ms: number | null;
      p95Ms: number | null;
      measuredCases: number;
    };
    telemetry: { pipeline: Usage; judges: Usage; total: Usage } | null;
  } | null;
};
