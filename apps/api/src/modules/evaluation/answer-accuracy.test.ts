import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../http/errors.ts";
import { scoreAnswerAccuracy, summarizeAnswerAccuracy } from "./answer-accuracy.ts";

const returnCase = {
  question: "What is the return window?",
  expectedAnswer: "30 days after delivery",
  expectedOutcome: "answered",
  scoringConfig: null,
} as const;
const exactMatch = { method: "deterministic", rule: "exact_match", caseSensitive: false } as const;
const rubric = {
  method: "llm_judge",
  rubric: "Pass only if the answer says 30 days after delivery.",
} as const;
const correctAnswer = { answer: " 30 days after Delivery. ", status: "answered" } as const;
const judgeMetadata = {
  model: "judge-model-snapshot",
  telemetry: { model: "judge-model-snapshot", latencyMs: 10 },
  prompt: { id: "rubric-grading", version: 2 },
  configuration: { model: "gpt-6-luna", maxOutputTokens: 400, reasoningEffort: "none" },
} as const;
type Judge = NonNullable<Parameters<typeof scoreAnswerAccuracy>[2]>;

describe("per-case answer accuracy", () => {
  it("uses the stored exact-match rule for a completed answer", async () => {
    const grade = vi.fn<Judge>();
    const result = await scoreAnswerAccuracy(
      { ...returnCase, scoringConfig: exactMatch },
      { ...correctAnswer, answer: " 30 days after Delivery " },
      grade,
    );
    expect(result).toMatchObject({
      metric: "answer_accuracy",
      scoringConfig: exactMatch,
      method: "deterministic",
      rule: "exact_match",
      status: "scored",
      score: 1,
    });
    expect(grade).not.toHaveBeenCalled();
  });

  it.each([exactMatch, rubric])(
    "fails a mismatched outcome before applying $method",
    async (scoringConfig) => {
      const grade = vi.fn<Judge>();
      const result = await scoreAnswerAccuracy(
        { ...returnCase, scoringConfig },
        { answer: returnCase.expectedAnswer, status: "insufficient_evidence" },
        grade,
      );
      expect(result).toMatchObject({
        scoringConfig,
        status: "scored",
        score: 0,
        rule: "outcome_match",
        evidence: { expected: "answered", actual: "insufficient_evidence" },
      });
      expect(grade).not.toHaveBeenCalled();
    },
  );

  it("can pass an expected abstention without a reference answer", async () => {
    await expect(
      scoreAnswerAccuracy(
        {
          question: "Do you repair bicycles?",
          expectedAnswer: null,
          expectedOutcome: "insufficient_evidence",
          scoringConfig: { method: "deterministic", rule: "outcome_match" },
        },
        { answer: "The sources do not cover bicycle repairs.", status: "insufficient_evidence" },
      ),
    ).resolves.toMatchObject({ status: "scored", score: 1, rule: "outcome_match" });
  });

  it.each([
    {
      verdict: "pass",
      answer: correctAnswer.answer,
      score: 1,
      rationale: "The window starts at delivery.",
    },
    {
      verdict: "fail",
      answer: "30 days after purchase.",
      score: 0,
      rationale: "The window starts at purchase.",
    },
  ] as const)(
    "maps a rubric verdict of $verdict to $score",
    async ({ verdict, answer, score, rationale }) => {
      const grade = vi.fn<Judge>().mockResolvedValue({ verdict, rationale, ...judgeMetadata });
      const result = await scoreAnswerAccuracy(
        { ...returnCase, scoringConfig: rubric },
        { answer, status: "answered" },
        grade,
      );
      expect(grade).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          input: {
            rubric: rubric.rubric,
            question: returnCase.question,
            expected: { answer: returnCase.expectedAnswer, outcome: returnCase.expectedOutcome },
            actual: { answer, outcome: "answered" },
          },
        }),
      );
      expect(result).toMatchObject({
        status: "scored",
        method: "llm_judge",
        score,
        rationale,
        judge: judgeMetadata,
        evidence: { expected: returnCase.expectedAnswer, actual: answer },
      });
    },
  );

  it("reports judge errors separately from a failed answer", async () => {
    const grade = vi
      .fn<Judge>()
      .mockRejectedValue(new ApiError(502, "JUDGE_INVALID_RESPONSE", "Private provider text"));
    const result = await scoreAnswerAccuracy(
      { ...returnCase, scoringConfig: rubric },
      correctAnswer,
      grade,
    );
    expect(result).toMatchObject({
      status: "scorer_failed",
      score: null,
      code: "JUDGE_INVALID_RESPONSE",
    });
    expect(JSON.stringify(result)).not.toContain("Private provider text");
  });

  it("reports a missing grader or expectation as unscored", async () => {
    await expect(scoreAnswerAccuracy(returnCase, correctAnswer)).resolves.toMatchObject({
      status: "unscored",
      score: null,
      reason: "missing_grader",
    });
    await expect(
      scoreAnswerAccuracy(
        { ...returnCase, expectedAnswer: null, scoringConfig: exactMatch },
        correctAnswer,
      ),
    ).resolves.toMatchObject({ status: "unscored", score: null, reason: "missing_expectation" });
  });
});

describe("answer accuracy summary", () => {
  it("calculates accuracy from scores and coverage from the whole batch", () => {
    expect(
      summarizeAnswerAccuracy([
        { status: "scored", score: 1 },
        { status: "scored", score: 1 },
        { status: "scored", score: 0 },
        { status: "unscored" },
        { status: "scorer_failed" },
        { status: "execution_failed" },
        { status: "not_run" },
      ]),
    ).toEqual({
      accuracy: 2 / 3,
      coverage: 3 / 7,
      totalCases: 7,
      scoredCases: 3,
      passedCases: 2,
      failedCases: 1,
      unscoredCases: 1,
      scorerFailures: 1,
      executionFailures: 1,
      notRunCases: 1,
    });
  });

  it("returns null accuracy without scores and null coverage for an empty batch", () => {
    expect(summarizeAnswerAccuracy([{ status: "scorer_failed" }])).toMatchObject({
      accuracy: null,
      coverage: 0,
      scoredCases: 0,
    });
    expect(summarizeAnswerAccuracy([])).toMatchObject({
      accuracy: null,
      coverage: null,
      totalCases: 0,
    });
  });
});
