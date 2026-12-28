import { describe, expect, it } from "vitest";
import { summarizeEvaluationRun } from "../evaluation/summary.ts";
import { changedConfigurationSections, compareEvaluationSummaries } from "./comparison.ts";

const failedRun = { status: "failed", redactedAt: null, topK: 5 } as const;
const unstarted = summarizeEvaluationRun(failedRun, [
  { status: "not_run", metrics: null, telemetry: null },
]);
const interrupted = summarizeEvaluationRun(failedRun, [
  { status: "execution_failed", metrics: null, telemetry: null },
]);

describe("experiment comparison differences", () => {
  it("preserves known zero usage and leaves unscored metric differences unavailable", () => {
    expect(compareEvaluationSummaries(unstarted, unstarted)).toMatchObject({
      accuracy: null,
      recall: null,
      precision: null,
      faithfulness: null,
      safetyViolationRate: null,
      errorRate: null,
      averagePipelineLatencyMs: null,
      p50PipelineLatencyMs: null,
      p95PipelineLatencyMs: null,
      coverage: { accuracy: 0, recall: 0, precision: 0, faithfulness: 0, safety: 0, errorRate: 0 },
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
      pipelineEstimatedCostUsd: 0,
      judgeEstimatedCostUsd: 0,
    });
  });

  it("keeps error rate unavailable for unstarted cases and compares coverage independently", () => {
    expect(unstarted?.errorRate).toEqual({ rate: null, attemptedCases: 0, coverage: 0 });
    expect(interrupted?.errorRate).toEqual({ rate: 1, attemptedCases: 1, coverage: 1 });
    expect(compareEvaluationSummaries(interrupted, unstarted)).toMatchObject({
      errorRate: null,
      coverage: { errorRate: 1 },
    });
    expect(compareEvaluationSummaries(interrupted, interrupted)).toMatchObject({ errorRate: 0 });
  });

  it("compares each percentile independently and reverses signs when the baseline changes", () => {
    const baseline = {
      ...unstarted!,
      pipelineLatency: { averageMs: 400, p50Ms: 300, p95Ms: 800, measuredCases: 5, coverage: 1 },
    };
    const candidate = {
      ...baseline,
      pipelineLatency: { ...baseline.pipelineLatency, p50Ms: 250, p95Ms: 900 },
    };
    expect(compareEvaluationSummaries(candidate, baseline)).toMatchObject({
      p50PipelineLatencyMs: -50,
      p95PipelineLatencyMs: 100,
    });
    expect(compareEvaluationSummaries(baseline, candidate)).toMatchObject({
      p50PipelineLatencyMs: 50,
      p95PipelineLatencyMs: -100,
    });
    expect(compareEvaluationSummaries(candidate, unstarted)).toMatchObject({
      p50PipelineLatencyMs: null,
      p95PipelineLatencyMs: null,
    });
  });

  it("keeps missing telemetry and unavailable summaries from producing differences", () => {
    for (const [candidate, baseline] of [
      [unstarted, interrupted],
      [interrupted, unstarted],
    ]) {
      expect(compareEvaluationSummaries(candidate, baseline)).toMatchObject({
        inputTokens: null,
        outputTokens: null,
        estimatedCostUsd: null,
        pipelineEstimatedCostUsd: null,
        judgeEstimatedCostUsd: null,
      });
    }
    expect(compareEvaluationSummaries(unstarted, null)).toBeNull();
    expect(compareEvaluationSummaries(null, unstarted)).toBeNull();
  });

  it("identifies changed configuration sections by their stored values", () => {
    const baseline = {
      embedding: { model: "text-embedding-3-small", dimensions: 1536 },
      chunking: { variants: [{ sizeTokens: 400, overlapTokens: 80 }] },
      retrieval: { topK: 3, minSimilarity: null },
      generation: { model: "gpt-6-luna" },
    };
    const candidate = {
      ...baseline,
      chunking: { variants: [{ sizeTokens: 800, overlapTokens: 80 }] },
      retrieval: { minSimilarity: null, topK: 10 },
    };
    expect(changedConfigurationSections(candidate, baseline)).toEqual(["chunking", "retrieval"]);
    expect(
      changedConfigurationSections(
        { ...baseline, retrieval: { minSimilarity: null, topK: 3 } },
        baseline,
      ),
    ).toEqual([]);
    expect(changedConfigurationSections(null, baseline)).toBeNull();
  });
});
