import { ApiError } from "../../http/errors.ts";
import type { CaseScoringConfig } from "../evaluation-datasets/validation.ts";
import type { GenerationResult } from "../generation/contracts.ts";
import { scoreDeterministicCase } from "./deterministic.ts";
import { createOpenAiJudge } from "./openai-judge.ts";
import { requestRubricGrade } from "./rubric.ts";

type AnswerAccuracyCase = {
  question: string;
  expectedAnswer: string | null;
  expectedOutcome: GenerationResult["status"] | null;
  scoringConfig: CaseScoringConfig | null;
};

type Judge = ReturnType<typeof createOpenAiJudge>;
type JudgeMetadata = Omit<Awaited<ReturnType<Judge>>, "verdict" | "rationale">;

type AnswerAccuracyResult = {
  metric: "answer_accuracy";
  scoringConfig: CaseScoringConfig | null;
} & (
  | ReturnType<typeof scoreDeterministicCase>
  | {
      method: null;
      status: "unscored";
      score: null;
      reason: "missing_grader";
      rationale: string;
    }
  | {
      method: "llm_judge";
      status: "scored";
      score: 0 | 1;
      rationale: string;
      evidence: { expected: string | null; actual: string };
      judge: JudgeMetadata;
    }
  | {
      method: "llm_judge";
      status: "scorer_failed";
      score: null;
      code: string;
      rationale: string;
    }
);

export async function scoreAnswerAccuracy(
  testCase: AnswerAccuracyCase,
  generation: Pick<GenerationResult, "answer" | "status">,
  grade?: Judge,
): Promise<AnswerAccuracyResult> {
  const { expectedAnswer, expectedOutcome, scoringConfig } = testCase;
  const result = { metric: "answer_accuracy", scoringConfig } as const;
  if (!scoringConfig) {
    return {
      ...result,
      method: null,
      status: "unscored",
      score: null,
      reason: "missing_grader",
      rationale: "The test case has no answer grader configured.",
    };
  }

  if (expectedOutcome !== null && expectedOutcome !== generation.status) {
    const outcomeCheck = { method: "deterministic", rule: "outcome_match" } as const;
    return {
      ...result,
      ...scoreDeterministicCase({ ...testCase, scoringConfig: outcomeCheck }, generation),
    };
  }

  if (scoringConfig.method === "deterministic") {
    return {
      ...result,
      ...scoreDeterministicCase({ ...testCase, scoringConfig }, generation),
    };
  }

  try {
    const { verdict, rationale, ...judge } = await requestRubricGrade(
      { ...testCase, scoringConfig },
      generation,
      grade ?? createOpenAiJudge(),
    );
    return {
      ...result,
      method: "llm_judge",
      status: "scored",
      score: verdict === "pass" ? 1 : 0,
      rationale,
      evidence: { expected: expectedAnswer, actual: generation.answer },
      judge,
    };
  } catch (error) {
    return {
      ...result,
      method: "llm_judge",
      status: "scorer_failed",
      score: null,
      code: error instanceof ApiError ? error.code : "JUDGE_PROVIDER_ERROR",
      rationale: "The judge could not produce an accuracy verdict.",
    };
  }
}

type CaseAccuracySummaryInput =
  | { status: "scored"; score: 0 | 1 }
  | { status: "unscored" | "scorer_failed" | "execution_failed" };

export function summarizeAnswerAccuracy(results: readonly CaseAccuracySummaryInput[]) {
  const counts = { scored: 0, unscored: 0, scorer_failed: 0, execution_failed: 0 };
  let passedCases = 0;
  for (const result of results) {
    counts[result.status]++;
    if (result.status === "scored") passedCases += result.score;
  }

  const totalCases = results.length;
  const scoredCases = counts.scored;
  return {
    accuracy: scoredCases > 0 ? passedCases / scoredCases : null,
    coverage: totalCases > 0 ? scoredCases / totalCases : null,
    totalCases,
    scoredCases,
    passedCases,
    failedCases: scoredCases - passedCases,
    unscoredCases: counts.unscored,
    scorerFailures: counts.scorer_failed,
    executionFailures: counts.execution_failed,
  };
}
