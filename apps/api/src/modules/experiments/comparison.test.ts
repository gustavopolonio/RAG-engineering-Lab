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
      averagePipelineLatencyMs: null,
      coverage: { accuracy: 0, recall: 0, precision: 0, faithfulness: 0, safety: 0 },
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
      pipelineEstimatedCostUsd: 0,
      judgeEstimatedCostUsd: 0,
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
