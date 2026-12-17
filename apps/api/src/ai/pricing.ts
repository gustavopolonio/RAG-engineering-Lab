export type CostEstimate = { amount: number; currency: string; pricingVersion: string };

const standardTextPrices = [
  {
    model: "gpt-6-luna",
    version: "openai-standard-gpt-6-luna-2026-12-08",
    effectiveFrom: "2026-12-08",
    currency: "USD",
    source: "https://developers.openai.com/api/docs/models/gpt-6-luna#pricing",
    maxStandardInputTokens: 272_000,
    perMillion: { input: 0.1, cachedInput: 0.01, cacheWrite: 0.125, output: 0.5 },
  },
  {
    model: "gpt-6.1-terra",
    version: "openai-standard-gpt-6.1-terra-2026-12-14",
    effectiveFrom: "2026-12-14",
    currency: "USD",
    source: "https://developers.openai.com/api/docs/models/gpt-6.1-terra#pricing",
    maxStandardInputTokens: 272_000,
    perMillion: { input: 1, cachedInput: 0.05, cacheWrite: 1.25, output: 5 },
  },
] as const;

type TextUsage = {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens: number;
};

export function estimateTextCost(
  model: string,
  createdAtMs: number,
  { inputTokens, outputTokens, cachedInputTokens, cacheWriteTokens }: TextUsage,
): CostEstimate | undefined {
  const price = standardTextPrices
    .filter((entry) => entry.model === model && Date.parse(entry.effectiveFrom) <= createdAtMs)
    .sort((left, right) => right.effectiveFrom.localeCompare(left.effectiveFrom))[0];
  const ordinaryInputTokens = inputTokens - cachedInputTokens - cacheWriteTokens;
  if (!price || ordinaryInputTokens < 0 || inputTokens > price.maxStandardInputTokens) {
    return undefined;
  }

  const { input, cachedInput, cacheWrite, output } = price.perMillion;
  const amount =
    (ordinaryInputTokens * input +
      cachedInputTokens * cachedInput +
      cacheWriteTokens * cacheWrite +
      outputTokens * output) /
    1_000_000;
  return { amount, currency: price.currency, pricingVersion: price.version };
}

const embeddingRates = [
  {
    model: "text-embedding-3-small",
    effectiveFrom: "2026-12-17",
    perMillion: 0.02,
    source: "https://developers.openai.com/api/docs/models/text-embedding-3-small#pricing",
  },
  {
    model: "text-embedding-3-large",
    effectiveFrom: "2026-12-17",
    perMillion: 0.13,
    source: "https://developers.openai.com/api/docs/models/text-embedding-3-large#pricing",
  },
] as const;

export function estimateEmbeddingCost(
  model: string,
  observedAtMs: number,
  inputTokens: number,
): CostEstimate | undefined {
  const price = embeddingRates
    .filter((entry) => entry.model === model && Date.parse(entry.effectiveFrom) <= observedAtMs)
    .sort((left, right) => right.effectiveFrom.localeCompare(left.effectiveFrom))[0];
  if (!price) return undefined;
  return {
    amount: (inputTokens * price.perMillion) / 1_000_000,
    currency: "USD",
    pricingVersion: `openai-standard-${model}-${price.effectiveFrom}`,
  };
}
