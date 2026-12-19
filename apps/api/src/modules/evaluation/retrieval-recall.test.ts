import { describe, expect, it } from "vitest";
import { scoreRetrievalRecallAtK, summarizeRetrievalRecallAtK } from "./retrieval-recall.ts";

const first = { chunkId: "returns-1", documentVersionId: "returns-v2" };
const duplicate = { chunkId: "returns-2", documentVersionId: "returns-v2" };
const unrelated = { chunkId: "warranty-1", documentVersionId: "warranty-v1" };
const later = { chunkId: "shipping-1", documentVersionId: "shipping-v1" };
const ranked = [first, duplicate, unrelated, later];
const expected = ["returns-v2", "shipping-v1"];

describe("retrieval recall at K", () => {
  it("takes the original top K chunks before counting distinct document versions", () => {
    const score = scoreRetrievalRecallAtK(expected, ranked, 3);
    expect(score).toMatchObject({
      metric: "retrieval_recall_at_k",
      method: "deterministic",
      topK: 3,
      status: "scored",
      score: 0.5,
      evidence: {
        rankedChunks: [first, duplicate, unrelated],
        expectedDocumentVersionIds: expected,
        retrievedDocumentVersionIds: ["returns-v2", "warranty-v1"],
        matchedDocumentVersionIds: ["returns-v2"],
        missedDocumentVersionIds: ["shipping-v1"],
      },
    });
    expect(scoreRetrievalRecallAtK(expected, ranked, 4)).toMatchObject({ score: 1 });
  });

  it("counts each expected version once and uses the results available within K", () => {
    const score = scoreRetrievalRecallAtK(["returns-v2", "returns-v2"], [first, duplicate], 5);
    expect(score).toMatchObject({
      score: 1,
      evidence: {
        expectedDocumentVersionIds: ["returns-v2"],
        matchedDocumentVersionIds: ["returns-v2"],
      },
    });
  });

  it("matches the exact document version and scores zero when no relevant version is returned", () => {
    expect(scoreRetrievalRecallAtK(["returns-v1"], [first], 1)).toMatchObject({
      score: 0,
      evidence: { matchedDocumentVersionIds: [], missedDocumentVersionIds: ["returns-v1"] },
    });
    expect(scoreRetrievalRecallAtK(expected, [], 3)).toMatchObject({
      status: "scored",
      score: 0,
      evidence: { missedDocumentVersionIds: expected },
    });
  });

  it("distinguishes an unlabeled case from a case expecting zero relevant sources", () => {
    expect(scoreRetrievalRecallAtK(null, ranked, 3)).toMatchObject({
      status: "unscored",
      score: null,
      reason: "unlabeled",
      evidence: { expectedDocumentVersionIds: null },
    });
    expect(scoreRetrievalRecallAtK([], ranked, 3)).toMatchObject({
      status: "unscored",
      score: null,
      reason: "no_relevant_sources",
      evidence: { expectedDocumentVersionIds: [] },
    });
  });

  it.each([0, -1, 1.5])("rejects an invalid cutoff of %s", (topK) => {
    expect(() => scoreRetrievalRecallAtK(expected, ranked, topK)).toThrow(RangeError);
  });
});

describe("retrieval recall summary", () => {
  it("averages scored cases equally and reports coverage for all attempts", () => {
    expect(
      summarizeRetrievalRecallAtK(3, [
        scoreRetrievalRecallAtK(expected, ranked, 3),
        scoreRetrievalRecallAtK(["returns-v2"], ranked, 3),
        scoreRetrievalRecallAtK(null, ranked, 3),
        scoreRetrievalRecallAtK([], ranked, 3),
        { status: "execution_failed" },
        { status: "not_run" },
      ]),
    ).toEqual({
      topK: 3,
      recall: 0.75,
      coverage: 2 / 6,
      totalCases: 6,
      scoredCases: 2,
      unlabeledCases: 1,
      noRelevantSourceCases: 1,
      executionFailures: 1,
      notRunCases: 1,
    });
  });

  it("keeps recall unavailable when there are no scored cases", () => {
    expect(summarizeRetrievalRecallAtK(3, [])).toMatchObject({ recall: null, coverage: null });
    expect(summarizeRetrievalRecallAtK(3, [scoreRetrievalRecallAtK([], [], 3)])).toMatchObject({
      recall: null,
      coverage: 0,
    });
  });

  it("rejects results computed at a different cutoff", () => {
    expect(() =>
      summarizeRetrievalRecallAtK(3, [scoreRetrievalRecallAtK(expected, ranked, 4)]),
    ).toThrow(RangeError);
  });
});
