import {
  collectRetrievalEvidence,
  type RankedChunk,
  type RetrievalEvidence,
} from "./retrieval-evidence.ts";
import { summarizeRetrievalScores } from "./retrieval-summary.ts";

type PrecisionResult = {
  metric: "retrieval_precision_at_k";
  method: "deterministic";
  topK: number;
  rationale: string;
  evidence: RetrievalEvidence & { irrelevantDocumentVersionIds: string[] | null };
} & (
  | { status: "scored"; score: number }
  | { status: "unscored"; score: null; reason: "unlabeled" | "no_relevant_sources_and_no_results" }
);

export function scoreRetrievalPrecisionAtK(
  expectedRelevantSourceIds: readonly string[] | null,
  rankedChunks: readonly RankedChunk[],
  topK: number,
): PrecisionResult {
  const evidence = collectRetrievalEvidence(expectedRelevantSourceIds, rankedChunks, topK);
  const {
    expectedDocumentVersionIds: expected,
    retrievedDocumentVersionIds: retrieved,
    matchedDocumentVersionIds: matched,
  } = evidence;
  const matchedIds = new Set(matched);
  const result = {
    metric: "retrieval_precision_at_k",
    method: "deterministic",
    topK,
    evidence: {
      ...evidence,
      irrelevantDocumentVersionIds:
        expected === null ? null : retrieved.filter((id) => !matchedIds.has(id)),
    },
  } as const;

  if (expected === null || (expected.length === 0 && retrieved.length === 0)) {
    return {
      ...result,
      status: "unscored",
      score: null,
      reason: expected === null ? "unlabeled" : "no_relevant_sources_and_no_results",
      rationale:
        expected === null
          ? "The test case has no relevance labels."
          : "The test case expects zero relevant document versions and retrieval returned none.",
    };
  }

  return {
    ...result,
    status: "scored",
    score: retrieved.length > 0 ? matched.length / retrieved.length : 0,
    rationale:
      retrieved.length > 0
        ? `${matched.length} of ${retrieved.length} distinct document versions retrieved in the first ${topK} ranks are relevant.`
        : "Retrieval returned no document versions for a case with expected relevant sources.",
  };
}

export function summarizeRetrievalPrecisionAtK(
  topK: number,
  results: readonly (PrecisionResult | { status: "execution_failed" } | { status: "not_run" })[],
) {
  const {
    meanScore: precision,
    inapplicableCases: emptyCases,
    ...counts
  } = summarizeRetrievalScores(topK, results, "Precision");
  return { ...counts, precision, emptyCases };
}
