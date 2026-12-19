export type BinaryScoreResult =
  | { status: "scored"; score: 0 | 1 }
  | { status: "unscored" | "scorer_failed" | "execution_failed" | "not_run" };

export function summarizeBinaryScores(results: readonly BinaryScoreResult[]) {
  const counts = { scored: 0, unscored: 0, scorer_failed: 0, execution_failed: 0, not_run: 0 };
  let passedCases = 0;
  for (const result of results) {
    counts[result.status]++;
    if (result.status === "scored") passedCases += result.score;
  }

  const totalCases = results.length;
  const scoredCases = counts.scored;
  return {
    passRate: scoredCases > 0 ? passedCases / scoredCases : null,
    coverage: totalCases > 0 ? scoredCases / totalCases : null,
    totalCases,
    scoredCases,
    passedCases,
    failedCases: scoredCases - passedCases,
    unscoredCases: counts.unscored,
    scorerFailures: counts.scorer_failed,
    executionFailures: counts.execution_failed,
    notRunCases: counts.not_run,
  };
}
