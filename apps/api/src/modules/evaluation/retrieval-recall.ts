import {
  collectRetrievalEvidence,
  type RankedChunk,
  type RetrievalEvidence,
} from "./retrieval-evidence.ts";
import { summarizeRetrievalScores } from "./retrieval-summary.ts";

type RecallResult = {
  metric: "retrieval_recall_at_k";
  method: "deterministic";
  topK: number;
  rationale: string;
  evidence: RetrievalEvidence;
} & (
  | { status: "scored"; score: number }
  | { status: "unscored"; score: null; reason: "unlabeled" | "no_relevant_sources" }
);

export function scoreRetrievalRecallAtK(
  expectedRelevantSourceIds: readonly string[] | null,
  rankedChunks: readonly RankedChunk[],
  topK: number,
): RecallResult {
  const evidence = collectRetrievalEvidence(expectedRelevantSourceIds, rankedChunks, topK);
  const { expectedDocumentVersionIds: expectedIds, matchedDocumentVersionIds: matched } = evidence;
  const result = {
    metric: "retrieval_recall_at_k",
    method: "deterministic",
    topK,
    evidence,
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
  const {
    meanScore: recall,
    inapplicableCases: noRelevantSourceCases,
    ...counts
  } = summarizeRetrievalScores(topK, results, "Recall");
  return { ...counts, recall, noRelevantSourceCases };
}
