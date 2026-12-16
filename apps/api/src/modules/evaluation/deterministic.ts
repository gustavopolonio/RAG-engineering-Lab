import type { CaseScoringConfig } from "../evaluation-datasets/validation.ts";
import type { GenerationResult } from "../generation/contracts.ts";

type DeterministicConfig = Extract<CaseScoringConfig, { method: "deterministic" }>;
type DeterministicCase = {
  scoringConfig: DeterministicConfig;
  expectedAnswer: string | null;
  expectedOutcome: GenerationResult["status"] | null;
};

type DeterministicScore = {
  method: "deterministic";
  rule: DeterministicConfig["rule"];
  rationale: string;
} & (
  | {
      status: "scored";
      score: 0 | 1;
      evidence: { expected: string; actual: string };
    }
  | {
      status: "unscored";
      score: null;
      reason: "missing_expectation";
      evidence: { expected: null; actual: string };
    }
);

function comparisonText(text: string, caseSensitive: boolean) {
  const trimmed = text.trim();
  return caseSensitive ? trimmed : trimmed.toLowerCase();
}

export function scoreDeterministicCase(
  { scoringConfig, expectedAnswer, expectedOutcome }: DeterministicCase,
  generation: Pick<GenerationResult, "answer" | "status">,
): DeterministicScore {
  const { method, rule } = scoringConfig;
  const expected = rule === "outcome_match" ? expectedOutcome : expectedAnswer;
  const actual = rule === "outcome_match" ? generation.status : generation.answer;
  const criterion = rule === "outcome_match" ? "outcome" : "answer";
  if (expected === null) {
    return {
      method,
      rule,
      status: "unscored",
      score: null,
      reason: "missing_expectation",
      rationale: `The test case has no expected ${criterion}.`,
      evidence: { expected, actual },
    };
  }

  const matches =
    scoringConfig.rule === "outcome_match"
      ? expected === actual
      : comparisonText(expected, scoringConfig.caseSensitive) ===
        comparisonText(actual, scoringConfig.caseSensitive);

  return {
    method,
    rule,
    status: "scored",
    score: matches ? 1 : 0,
    rationale: matches
      ? `The pipeline ${criterion} matches the expectation.`
      : `The pipeline ${criterion} differs from the expectation.`,
    evidence: { expected, actual },
  };
}
