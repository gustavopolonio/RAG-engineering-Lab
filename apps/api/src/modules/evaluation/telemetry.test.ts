import { describe, expect, it } from "vitest";
import type { ProviderCall } from "../../ai/telemetry.ts";
import { summarizeEvaluationTelemetry } from "./telemetry.ts";

function completedCall(model: string, estimatedCost: number, outputTokens: number): ProviderCall {
  return {
    status: "completed",
    telemetry: {
      model,
      latencyMs: 20,
      inputTokens: 10,
      outputTokens,
      estimatedCost: { amount: estimatedCost, currency: "USD", pricingVersion: "fixture-rate" },
    },
  };
}

describe("evaluation telemetry", () => {
  const embedding = completedCall("text-embedding-3-small", 0.0000002, 0);
  const generation = completedCall("gpt-6-luna", 0.000005, 8);
  const accuracy = completedCall("gpt-6-luna", 0.000003, 4);
  const safety = completedCall("gpt-6-luna", 0.000006, 10);

  it("reports wall-clock pipeline latency, provider usage, and separate judge costs", () => {
    const metrics = summarizeEvaluationTelemetry(
      { latencyMs: 75, calls: { queryEmbedding: [embedding], generation: [generation] } },
      { accuracy: [accuracy], faithfulness: [], safety: [safety] },
    );
    expect(metrics).toMatchObject({
      pipeline: {
        latencyMs: 75,
        queryEmbedding: { calls: [embedding], outputTokens: 0 },
        generation: { calls: [generation], outputTokens: 8 },
        totals: {
          providerLatencyMs: 40,
          inputTokens: 20,
          outputTokens: 8,
          estimatedCost: { amount: expect.closeTo(0.0000052, 12), currency: "USD" },
        },
      },
      judges: {
        accuracy: { calls: [accuracy] },
        faithfulness: { calls: [], estimatedCost: { amount: 0, currency: "USD" } },
        safety: { calls: [safety] },
        totals: {
          inputTokens: 20,
          outputTokens: 14,
          estimatedCost: { amount: expect.closeTo(0.000009, 12), currency: "USD" },
        },
      },
      totalEstimatedCost: { amount: expect.closeTo(0.0000142, 12), currency: "USD" },
    });
  });

  it("keeps the total unavailable when a provider attempt has no usage", () => {
    const failedCall = {
      status: "failed",
      telemetry: { model: "gpt-6-luna", latencyMs: 15 },
    } as const;
    const metrics = summarizeEvaluationTelemetry(
      {
        latencyMs: 70,
        calls: { queryEmbedding: [embedding], generation: [failedCall, generation] },
      },
      { accuracy: [], faithfulness: [], safety: [safety] },
    );
    expect(metrics).toMatchObject({
      pipeline: {
        queryEmbedding: { estimatedCost: { amount: 0.0000002, currency: "USD" } },
        generation: { calls: [failedCall, generation], estimatedCost: null },
        totals: {
          estimatedCost: null,
          inputTokens: null,
          outputTokens: null,
          providerLatencyMs: 55,
        },
      },
      judges: { totals: { estimatedCost: { amount: 0.000006, currency: "USD" } } },
      totalEstimatedCost: null,
    });
  });

  it("preserves known pipeline cost when all judge calls were skipped", () => {
    const metrics = summarizeEvaluationTelemetry(
      { latencyMs: 25, calls: { queryEmbedding: [embedding], generation: [] } },
      { accuracy: [], faithfulness: [], safety: [] },
    );
    expect(metrics).toMatchObject({
      pipeline: { totals: { estimatedCost: { amount: 0.0000002, currency: "USD" } } },
      judges: { totals: { estimatedCost: { amount: 0, currency: "USD" } } },
      totalEstimatedCost: { amount: 0.0000002, currency: "USD" },
    });
  });
});
