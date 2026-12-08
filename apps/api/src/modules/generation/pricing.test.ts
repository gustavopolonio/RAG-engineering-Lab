import { describe, expect, it } from "vitest";
import { estimateGenerationCost } from "./pricing.ts";

const publishedAt = Date.parse("2026-12-08");
const uncachedUsage = {
  inputTokens: 2_000,
  outputTokens: 200,
  cachedInputTokens: 0,
  cacheWriteTokens: 0,
};

describe("generation cost estimates", () => {
  it("applies the dated Standard rates to input and output tokens", () => {
    expect(estimateGenerationCost("gpt-6-luna", publishedAt, uncachedUsage)).toEqual({
      amount: expect.closeTo(0.0003, 12),
      currency: "USD",
      pricingVersion: "openai-standard-gpt-6-luna-2026-12-08",
    });
  });

  it("prices cache reads and writes separately from ordinary input", () => {
    expect(
      estimateGenerationCost("gpt-6-luna", publishedAt, {
        ...uncachedUsage,
        cachedInputTokens: 1_000,
        cacheWriteTokens: 400,
      })?.amount,
    ).toBeCloseTo(0.00022, 12);
  });

  it("omits the estimate when model, effective date, or usage has no applicable rate", () => {
    expect(estimateGenerationCost("unknown-model", publishedAt, uncachedUsage)).toBeUndefined();
    expect(estimateGenerationCost("gpt-6-luna", publishedAt - 1, uncachedUsage)).toBeUndefined();
    expect(
      estimateGenerationCost("gpt-6-luna", publishedAt, {
        ...uncachedUsage,
        inputTokens: 272_001,
      }),
    ).toBeUndefined();
    expect(
      estimateGenerationCost("gpt-6-luna", publishedAt, {
        ...uncachedUsage,
        cachedInputTokens: 2_000,
        cacheWriteTokens: 1,
      }),
    ).toBeUndefined();
  });
});
