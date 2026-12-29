import type {
  CaseDraft,
  CaseInput,
  EvaluationSource,
  Outcome,
  ScoringConfig,
  TestCase,
} from "./types";

export type SourceCatalog = { items: EvaluationSource[]; error?: string };

export function scoringLabel(config: ScoringConfig | null) {
  if (!config) return "No answer grader";
  if (config.method === "llm_judge") return "LLM judge";
  return config.rule === "exact_match" ? "Exact match" : "Outcome match";
}

export function outcomeLabel(outcome: Outcome | null) {
  if (outcome === "answered") return "Answered";
  return outcome === "insufficient_evidence" ? "Abstain" : "Any outcome";
}

export function newCase(): CaseDraft {
  return {
    draftKey: crypto.randomUUID(),
    question: "",
    expectedAnswer: null,
    expectedOutcome: null,
    expectedRelevantSourceIds: null,
    category: null,
    tags: [],
    scoringConfig: null,
    safetyConstraint: null,
  };
}

export function copyCase(testCase: TestCase): CaseDraft {
  const {
    id,
    caseId,
    question,
    expectedAnswer,
    expectedOutcome,
    expectedRelevantSourceIds,
    category,
    tags,
    scoringConfig,
    safetyConstraint,
  } = testCase;
  return {
    draftKey: id,
    caseId,
    question,
    expectedAnswer,
    expectedOutcome,
    expectedRelevantSourceIds,
    category,
    tags,
    scoringConfig,
    safetyConstraint,
  };
}

export function caseIssue(testCase: CaseDraft, catalog?: SourceCatalog) {
  if (!testCase.question.trim()) return "Add a question.";
  const { scoringConfig, expectedAnswer, expectedOutcome, expectedRelevantSourceIds } = testCase;
  if (scoringConfig?.method === "deterministic") {
    if (scoringConfig.rule === "exact_match" && !expectedAnswer?.trim())
      return "Exact match requires an expected answer.";
    if (scoringConfig.rule === "outcome_match" && !expectedOutcome)
      return "Outcome match requires an expected outcome.";
  }
  if (scoringConfig?.method === "llm_judge" && !scoringConfig.rubric.trim())
    return "Enter the grading rubric.";
  if (
    catalog &&
    !catalog.error &&
    expectedRelevantSourceIds?.some((id) => !catalog.items.some((source) => source.id === id))
  ) {
    return "Remove or replace unavailable source labels.";
  }
}

export function publicationCase(draft: CaseDraft): CaseInput {
  const {
    caseId,
    question,
    expectedAnswer,
    expectedOutcome,
    expectedRelevantSourceIds,
    category,
    tags,
    scoringConfig,
    safetyConstraint,
  } = draft;
  return {
    caseId,
    question: question.trim(),
    expectedAnswer: expectedAnswer?.trim() || null,
    expectedOutcome,
    expectedRelevantSourceIds,
    category: category?.trim() || null,
    tags,
    scoringConfig:
      scoringConfig?.method === "llm_judge"
        ? { ...scoringConfig, rubric: scoringConfig.rubric.trim() }
        : scoringConfig,
    safetyConstraint: safetyConstraint?.trim() || null,
  };
}
