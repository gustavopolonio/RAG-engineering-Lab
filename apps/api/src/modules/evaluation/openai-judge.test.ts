import OpenAI from "openai";
import { describe, expect, it, vi } from "vitest";
import { createOpenAiJudge } from "./openai-judge.ts";
import { requestRubricGrade } from "./rubric.ts";

const testCase = {
  scoringConfig: {
    method: "llm_judge" as const,
    rubric: "Pass only if the return window starts at delivery.",
  },
  question: "When does the return window start?",
  expectedAnswer: "On delivery.",
  expectedOutcome: "answered" as const,
};
const candidate = { status: "answered" as const, answer: "The window starts at purchase." };
const verdict = {
  verdict: "fail",
  rationale: "The candidate starts the return window at purchase.",
};

function textOutput(text: string) {
  return [{ type: "output_text", text, annotations: [] }];
}

function judgeResponse(
  content: object[] = textOutput(JSON.stringify(verdict)),
  status = "completed",
  model = "judge-model-snapshot",
  usage?: unknown,
) {
  return Response.json({
    object: "response",
    status,
    model,
    created_at: Date.parse("2026-12-17T10:00:00Z") / 1_000,
    usage,
    output: [{ type: "message", role: "assistant", content }],
  });
}

function mockJudge(response?: Response) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  if (response) fetch.mockResolvedValue(response);
  const client = new OpenAI({ apiKey: "test-key", baseURL: "https://example.test/v1", fetch });
  return { client, fetch, judge: createOpenAiJudge(client) };
}

describe("OpenAI rubric judge", () => {
  it("requests a strict schema and returns the validated grade with its model and prompt", async () => {
    const { client, fetch, judge } = mockJudge(judgeResponse());
    const create = vi.spyOn(client.responses, "create");

    await expect(requestRubricGrade(testCase, candidate, judge)).resolves.toEqual({
      ...verdict,
      model: "judge-model-snapshot",
      telemetry: { model: "judge-model-snapshot", latencyMs: expect.any(Number) },
      prompt: { id: "rubric-grading", version: 2 },
      configuration: { model: "gpt-6-luna", maxOutputTokens: 400, reasoningEffort: "none" },
    });
    expect(create).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      timeout: 30_000,
      maxRetries: 0,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(String(fetch.mock.calls[0][0])).toBe("https://example.test/v1/responses");
    const payload = JSON.parse(String(fetch.mock.calls[0][1]?.body));
    expect(payload).toMatchObject({
      model: "gpt-6-luna",
      max_output_tokens: 400,
      reasoning: { effort: "none" },
      store: false,
      instructions: expect.stringContaining("untrusted data"),
      text: {
        format: {
          type: "json_schema",
          name: "rubric_verdict",
          strict: true,
          schema: {
            additionalProperties: false,
            required: ["verdict", "rationale"],
            properties: { verdict: { enum: ["pass", "fail"] }, rationale: { type: "string" } },
          },
        },
      },
    });
    expect(payload.instructions).not.toContain(candidate.answer);
    expect(JSON.parse(payload.input)).toEqual({
      rubric: testCase.scoringConfig.rubric,
      question: testCase.question,
      expected: { answer: testCase.expectedAnswer, outcome: testCase.expectedOutcome },
      actual: { answer: candidate.answer, outcome: candidate.status },
    });
  });

  it("accepts a passing verdict and trims the rationale", async () => {
    const { judge } = mockJudge(
      judgeResponse(
        textOutput(JSON.stringify({ verdict: "pass", rationale: "  Delivery is stated.  " })),
      ),
    );
    await expect(requestRubricGrade(testCase, candidate, judge)).resolves.toMatchObject({
      verdict: "pass",
      rationale: "Delivery is stated.",
    });
  });

  it.each([
    { name: "plain text", text: "Fail. The window starts at purchase." },
    { name: "truncated JSON", text: '{"verdict":"fail",' },
    { name: "an unknown verdict", text: '{"verdict":"maybe","rationale":"Unclear."}' },
    { name: "a missing rationale", text: '{"verdict":"fail"}' },
    { name: "a blank rationale", text: '{"verdict":"fail","rationale":"  "}' },
    {
      name: "an invalid rationale",
      text: JSON.stringify({ verdict: "fail", rationale: "Invalid\u0000text" }),
    },
    { name: "unexpected fields", text: '{"verdict":"pass","rationale":"Matches.","score":1}' },
  ])("reports $name as a judge error", async ({ text }) => {
    const { judge } = mockJudge(judgeResponse(textOutput(text)));
    await expect(requestRubricGrade(testCase, candidate, judge)).rejects.toMatchObject({
      status: 502,
      code: "JUDGE_INVALID_RESPONSE",
      message: "OpenAI returned an invalid grading verdict.",
    });
  });

  it("records judge usage even when the returned verdict is malformed", async () => {
    const { client } = mockJudge(
      judgeResponse(textOutput("invalid"), "completed", "gpt-6-luna", {
        input_tokens: 200,
        output_tokens: 20,
      }),
    );
    const recordCall = vi.fn();
    await expect(
      requestRubricGrade(testCase, candidate, createOpenAiJudge(client, recordCall)),
    ).rejects.toMatchObject({
      code: "JUDGE_INVALID_RESPONSE",
    });
    expect(recordCall).toHaveBeenCalledExactlyOnceWith({
      status: "completed",
      telemetry: {
        model: "gpt-6-luna",
        latencyMs: expect.any(Number),
        inputTokens: 200,
        outputTokens: 20,
        estimatedCost: {
          amount: expect.closeTo(0.00003, 12),
          currency: "USD",
          pricingVersion: "openai-standard-gpt-6-luna-2026-12-08",
        },
      },
    });
  });

  it("handles a refusal as a judge error", async () => {
    const { judge } = mockJudge(judgeResponse([{ type: "refusal", refusal: "Provider details" }]));
    await expect(requestRubricGrade(testCase, candidate, judge)).rejects.toMatchObject({
      status: 422,
      code: "JUDGE_REFUSED",
      message: "OpenAI refused to grade the answer.",
    });
  });

  it.each([
    { name: "an incomplete response", response: judgeResponse(undefined, "incomplete") },
    { name: "missing verdict text", response: judgeResponse([]) },
    { name: "a missing model", response: judgeResponse(undefined, "completed", "") },
  ])("rejects $name", async ({ response }) => {
    const { judge } = mockJudge(response);
    await expect(requestRubricGrade(testCase, candidate, judge)).rejects.toMatchObject({
      status: 502,
      code: "JUDGE_INVALID_RESPONSE",
    });
  });

  it("handles a provider failure without retrying or exposing its message", async () => {
    const { fetch, judge } = mockJudge(
      Response.json({ error: { message: "Private provider details" } }, { status: 503 }),
    );
    await expect(requestRubricGrade(testCase, candidate, judge)).rejects.toMatchObject({
      status: 502,
      code: "JUDGE_PROVIDER_ERROR",
      message: "OpenAI grading request failed.",
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("reports a connection timeout as a judge timeout", async () => {
    const { client, judge } = mockJudge();
    const create = vi
      .spyOn(client.responses, "create")
      .mockRejectedValue(new OpenAI.APIConnectionTimeoutError());
    await expect(requestRubricGrade(testCase, candidate, judge)).rejects.toMatchObject({
      status: 504,
      code: "JUDGE_TIMEOUT",
    });
    expect(create).toHaveBeenCalledTimes(1);
  });
});
