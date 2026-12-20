import { validateRankingOptions } from "../retrieval/validation.ts";

type RetrievalScore =
  | { status: "scored"; score: number; topK: number }
  | { status: "unscored"; reason: string; topK: number }
  | { status: "execution_failed" }
  | { status: "not_run" };

export function summarizeRetrievalScores(
  topK: number,
  results: readonly RetrievalScore[],
  metric: "Recall" | "Precision",
) {
  validateRankingOptions(topK);
  let totalScore = 0;
  let scoredCases = 0;
  let unlabeledCases = 0;
  let inapplicableCases = 0;
  let executionFailures = 0;
  let notRunCases = 0;
  for (const result of results) {
    if (result.status === "execution_failed") {
      executionFailures++;
      continue;
    }
    if (result.status === "not_run") {
      notRunCases++;
      continue;
    }
    if (result.topK !== topK) {
      throw new RangeError(`Retrieval ${metric} results must use the same Top-K cutoff.`);
    }
    if (result.status === "scored") {
      scoredCases++;
      totalScore += result.score;
    } else if (result.reason === "unlabeled") {
      unlabeledCases++;
    } else {
      inapplicableCases++;
    }
  }

  const totalCases = results.length;
  return {
    topK,
    meanScore: scoredCases > 0 ? totalScore / scoredCases : null,
    coverage: totalCases > 0 ? scoredCases / totalCases : null,
    totalCases,
    scoredCases,
    unlabeledCases,
    inapplicableCases,
    executionFailures,
    notRunCases,
  };
}
