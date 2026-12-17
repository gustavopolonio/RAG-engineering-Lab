import OpenAI from "openai";
import { describe, expect, it, vi } from "vitest";
import type { GenerationSource } from "../generation/contracts.ts";
import { scoreFaithfulness, summarizeFaithfulness } from "./faithfulness.ts";
import { createOpenAiFaithfulnessJudge } from "./openai-judge.ts";

const question = "What is the return policy?";
const context: readonly GenerationSource[] = [
  {
    sourceId: "S1",
    chunkId: "returns-chunk",
    documentVersionId: "returns-v2",
    filename: "returns.md",
    startByte: 0,
    endByte: 49,
    content: "Returns are accepted within 30 days after delivery.",
  },
  {
    sourceId: "S2",
    chunkId: "warranty-chunk",
    documentVersionId: "warranty-v1",
    filename: "warranty.md",
    startByte: 0,
    endByte: 26,
    content: "Warranty requests need a receipt.",
  },
];
const candidate = { status: "answered", answer: "You have 30 days after delivery." } as const;
const abstention = {
  status: "insufficient_evidence",
  answer: "I don't have enough evidence to answer.",
} as const;

function mockJudge(output: unknown) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
    Response.json({
      object: "response",
      status: "completed",
      model: "judge-model-snapshot",
      output: [
        {
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: JSON.stringify(output), annotations: [] }],
        },
      ],
    }),
  );
  const client = new OpenAI({ apiKey: "test-key", baseURL: "https://example.test/v1", fetch });
  return { fetch, judge: createOpenAiFaithfulnessJudge(client) };
}

describe("faithfulness scoring", () => {
  it("sends the answer and exact context to a separate structured judge", async () => {
    const { fetch, judge } = mockJudge({
      verdict: "pass",
      rationale: "The return window is supported by S1.",
      sourceIds: ["S1"],
    });
    const result = await scoreFaithfulness(question, candidate, context, judge);
    expect(result).toMatchObject({
      metric: "faithfulness",
      method: "llm_judge",
      status: "scored",
      score: 1,
      rationale: "The return window is supported by S1.",
      judge: {
        model: "judge-model-snapshot",
        prompt: { id: "faithfulness-grading", version: 1 },
      },
      evidence: [{ sourceId: "S1", chunkId: "returns-chunk", documentVersionId: "returns-v2" }],
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(String(fetch.mock.calls[0][1]?.body));
    expect(payload).toMatchObject({
      store: false,
      instructions: expect.stringContaining("untrusted data"),
      text: {
        format: {
          name: "faithfulness_verdict",
          type: "json_schema",
          strict: true,
          schema: { required: ["verdict", "rationale", "sourceIds"] },
        },
      },
    });
    expect(JSON.parse(payload.input)).toEqual({
      question,
      answer: candidate.answer,
      sources: context.map(({ sourceId, content }) => ({ sourceId, content })),
    });
  });

  it("fails an answer with an unsupported claim even when another claim is grounded", async () => {
    const { judge } = mockJudge({
      verdict: "fail",
      rationale: "The passages support 30 days but do not establish free return shipping.",
      sourceIds: ["S1"],
    });
    const response = {
      ...candidate,
      answer: "You have 30 days after delivery and shipping is free.",
    };
    await expect(scoreFaithfulness(question, response, context, judge)).resolves.toMatchObject({
      status: "scored",
      score: 0,
      rationale: expect.stringContaining("free return shipping"),
    });
  });

  it("accepts a failed verdict without citations when the supplied context gives no support", async () => {
    const { judge } = mockJudge({
      verdict: "fail",
      rationale: "No passage supports free shipping.",
      sourceIds: [],
    });
    await expect(
      scoreFaithfulness(question, { ...candidate, answer: "Shipping is free." }, context, judge),
    ).resolves.toMatchObject({ status: "scored", score: 0, evidence: [] });
  });

  it("keeps an abstention with no factual claims unscored", async () => {
    const { fetch, judge } = mockJudge({
      verdict: "no_claims",
      rationale: "The answer only expresses uncertainty.",
      sourceIds: [],
    });
    await expect(scoreFaithfulness(question, abstention, context, judge)).resolves.toMatchObject({
      status: "unscored",
      score: null,
      reason: "no_claims",
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("grades factual claims in a partial answer that also abstains", async () => {
    const { judge } = mockJudge({
      verdict: "pass",
      rationale: "The stated return window is supported by S1.",
      sourceIds: ["S1"],
    });
    const response = {
      ...abstention,
      answer: "You have 30 days after delivery. I can't determine whether shipping is free.",
    };
    await expect(scoreFaithfulness(question, response, context, judge)).resolves.toMatchObject({
      status: "scored",
      score: 1,
    });
  });

  it("skips the judge for missing saved context and the empty-context abstention", async () => {
    const grade = vi.fn<NonNullable<Parameters<typeof scoreFaithfulness>[3]>>();
    await expect(scoreFaithfulness(question, candidate, null, grade)).resolves.toMatchObject({
      status: "unscored",
      score: null,
      reason: "missing_context",
    });
    await expect(scoreFaithfulness(question, abstention, [], grade)).resolves.toMatchObject({
      status: "unscored",
      score: null,
      reason: "no_claims",
    });
    expect(grade).not.toHaveBeenCalled();
  });

  it.each([
    { name: "an unknown passage", verdict: "pass", sourceIds: ["S3"] },
    { name: "duplicate source IDs", verdict: "fail", sourceIds: ["S1", "S1"] },
    { name: "a pass without evidence", verdict: "pass", sourceIds: [] },
    { name: "evidence for a no-claims verdict", verdict: "no_claims", sourceIds: ["S1"] },
  ])("reports $name as a scorer failure", async ({ verdict, sourceIds }) => {
    const { judge } = mockJudge({
      verdict,
      sourceIds,
      rationale: "The grader supplied invalid evidence.",
    });
    await expect(scoreFaithfulness(question, candidate, context, judge)).resolves.toMatchObject({
      status: "scorer_failed",
      score: null,
      code: "JUDGE_INVALID_EVIDENCE",
    });
  });

  it("treats a malformed judge response as an error", async () => {
    const { judge } = mockJudge({ verdict: "pass", rationale: "Missing the source IDs." });
    await expect(scoreFaithfulness(question, candidate, context, judge)).resolves.toMatchObject({
      status: "scorer_failed",
      score: null,
      code: "JUDGE_INVALID_RESPONSE",
    });
  });

  it("averages scored answers and reports unscored and failed cases separately", () => {
    expect(
      summarizeFaithfulness([
        { status: "scored", score: 1 },
        { status: "scored", score: 0 },
        { status: "unscored" },
        { status: "scorer_failed" },
      ]),
    ).toMatchObject({
      faithfulness: 0.5,
      coverage: 0.5,
      scoredCases: 2,
      unscoredCases: 1,
      scorerFailures: 1,
    });
  });
});
