import type { RetrievedChunk } from "../retrieval/contracts.ts";
import { validateRankingOptions } from "../retrieval/validation.ts";

type RankedChunk = Pick<RetrievedChunk, "chunkId" | "documentVersionId">;
type RecallResult = {
  metric: "retrieval_recall_at_k";
  method: "deterministic";
  topK: number;
  rationale: string;
  evidence: {
    rankedChunks: readonly RankedChunk[];
    expectedDocumentVersionIds: readonly string[] | null;
    retrievedDocumentVersionIds: readonly string[];
    matchedDocumentVersionIds: readonly string[];
    missedDocumentVersionIds: readonly string[];
  };
} & (
  | { status: "scored"; score: number }
  | { status: "unscored"; score: null; reason: "unlabeled" | "no_relevant_sources" }
);

export function scoreRetrievalRecallAtK(
  expectedRelevantSourceIds: readonly string[] | null,
  rankedChunks: readonly RankedChunk[],
  topK: number,
): RecallResult {
  validateRankingOptions(topK);
  // Duplicate chunks still occupy their original slots in the ranking.
  const chunksAtK = rankedChunks
    .slice(0, topK)
    .map(({ chunkId, documentVersionId }) => ({ chunkId, documentVersionId }));
  const retrievedIds = new Set(chunksAtK.map(({ documentVersionId }) => documentVersionId));
  const expectedIds =
    expectedRelevantSourceIds === null ? null : [...new Set(expectedRelevantSourceIds)];
  const matched = expectedIds?.filter((id) => retrievedIds.has(id)) ?? [];
  const missed = expectedIds?.filter((id) => !retrievedIds.has(id)) ?? [];
  const result = {
    metric: "retrieval_recall_at_k",
    method: "deterministic",
    topK,
    evidence: {
      rankedChunks: chunksAtK,
      expectedDocumentVersionIds: expectedIds,
      retrievedDocumentVersionIds: [...retrievedIds],
      matchedDocumentVersionIds: matched,
      missedDocumentVersionIds: missed,
    },
  } as const;

  if (!expectedIds?.length) {
    return {
      ...result,
      status: "unscored",
      score: null,
      reason: expectedIds === null ? "unlabeled" : "no_relevant_sources",
      rationale:
        expectedIds === null
          ? "The test case has no relevance labels."
          : "The test case is labeled as having zero relevant document versions.",
    };
  }

  return {
    ...result,
    status: "scored",
    score: matched.length / expectedIds.length,
    rationale: `Retrieved ${matched.length} of ${expectedIds.length} expected document versions in the first ${topK} ranks.`,
  };
}

export function summarizeRetrievalRecallAtK(
  topK: number,
  results: readonly (RecallResult | { status: "execution_failed" } | { status: "not_run" })[],
) {
  validateRankingOptions(topK);
  let totalScore = 0;
  let scoredCases = 0;
  let unlabeledCases = 0;
  let noRelevantSourceCases = 0;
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
      throw new RangeError("Retrieval Recall results must use the same Top-K cutoff.");
    }
    if (result.status === "scored") {
      scoredCases++;
      totalScore += result.score;
    } else if (result.reason === "unlabeled") {
      unlabeledCases++;
    } else {
      noRelevantSourceCases++;
    }
  }

  const totalCases = results.length;
  return {
    topK,
    recall: scoredCases > 0 ? totalScore / scoredCases : null,
    coverage: totalCases > 0 ? scoredCases / totalCases : null,
    totalCases,
    scoredCases,
    unlabeledCases,
    noRelevantSourceCases,
    executionFailures,
    notRunCases,
  };
}
