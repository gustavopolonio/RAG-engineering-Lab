import { describe, expect, it } from "vitest";
import { estimateEmbeddingCost, estimateTextCost } from "./pricing.ts";

const publishedAt = Date.parse("2026-12-08");
const uncachedUsage = {
  inputTokens: 2_000,
  outputTokens: 200,
  cachedInputTokens: 0,
  cacheWriteTokens: 0,
};

describe("generation cost estimates", () => {
  it("applies the dated Standard rates to input and output tokens", () => {
    expect(estimateTextCost("gpt-6-luna", publishedAt, uncachedUsage)).toEqual({
      amount: expect.closeTo(0.0003, 12),
      currency: "USD",
      pricingVersion: "openai-standard-gpt-6-luna-2026-12-08",
    });
  });

  it("prices cache reads and writes separately from ordinary input", () => {
    expect(
      estimateTextCost("gpt-6-luna", publishedAt, {
        ...uncachedUsage,
        cachedInputTokens: 1_000,
        cacheWriteTokens: 400,
      })?.amount,
    ).toBeCloseTo(0.00022, 12);
  });

  it("omits the estimate when model, effective date, or usage has no applicable rate", () => {
    expect(estimateTextCost("unknown-model", publishedAt, uncachedUsage)).toBeUndefined();
    expect(estimateTextCost("gpt-6-luna", publishedAt - 1, uncachedUsage)).toBeUndefined();
    expect(
      estimateTextCost("gpt-6-luna", publishedAt, {
        ...uncachedUsage,
        inputTokens: 272_001,
      }),
    ).toBeUndefined();
    expect(
      estimateTextCost("gpt-6-luna", publishedAt, {
        ...uncachedUsage,
        cachedInputTokens: 2_000,
        cacheWriteTokens: 1,
      }),
    ).toBeUndefined();
  });
});

describe("query embedding cost estimates", () => {
  const observedAt = Date.parse("2026-12-17");
  it.each([
    ["text-embedding-3-small", 0.00002],
    ["text-embedding-3-large", 0.00013],
  ])("prices only the input tokens for %s", (model, amount) => {
    expect(estimateEmbeddingCost(model, observedAt, 1_000)).toEqual({
      amount: expect.closeTo(amount, 12),
      currency: "USD",
      pricingVersion: `openai-standard-${model}-2026-12-17`,
    });
  });

  it("leaves cost unavailable for unknown models and earlier observations", () => {
    expect(estimateEmbeddingCost("unknown-model", observedAt, 1_000)).toBeUndefined();
    expect(estimateEmbeddingCost("text-embedding-3-large", observedAt - 1, 1_000)).toBeUndefined();
  });
});
