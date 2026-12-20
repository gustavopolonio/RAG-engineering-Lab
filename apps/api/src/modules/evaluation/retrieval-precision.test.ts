import { describe, expect, it } from "vitest";
import {
  scoreRetrievalPrecisionAtK,
  summarizeRetrievalPrecisionAtK,
} from "./retrieval-precision.ts";

const returns = { chunkId: "returns-1", documentVersionId: "returns-v2" };
const duplicate = { chunkId: "returns-2", documentVersionId: "returns-v2" };
const unrelated = { chunkId: "warranty-1", documentVersionId: "warranty-v1" };
const shipping = { chunkId: "shipping-1", documentVersionId: "shipping-v1" };
const expected = ["returns-v2", "shipping-v1"];
const ranked = [returns, duplicate, unrelated, shipping];

describe("retrieval precision at K", () => {
  it("counts distinct document versions after applying the cutoff to the original ranking", () => {
    expect(scoreRetrievalPrecisionAtK(expected, ranked, 3)).toMatchObject({
      metric: "retrieval_precision_at_k",
      method: "deterministic",
      topK: 3,
      status: "scored",
      score: 1 / 2,
      evidence: {
        rankedChunks: [returns, duplicate, unrelated],
        expectedDocumentVersionIds: expected,
        retrievedDocumentVersionIds: ["returns-v2", "warranty-v1"],
        matchedDocumentVersionIds: ["returns-v2"],
        missedDocumentVersionIds: ["shipping-v1"],
        irrelevantDocumentVersionIds: ["warranty-v1"],
      },
    });
    expect(scoreRetrievalPrecisionAtK(expected, ranked, 4)).toMatchObject({ score: 2 / 3 });
  });

  it("uses the actual distinct versions returned when fewer chunks satisfy the threshold", () => {
    expect(scoreRetrievalPrecisionAtK(expected, [returns, duplicate], 5)).toMatchObject({
      score: 1,
      evidence: {
        retrievedDocumentVersionIds: ["returns-v2"],
        matchedDocumentVersionIds: ["returns-v2"],
        irrelevantDocumentVersionIds: [],
      },
    });
    expect(scoreRetrievalPrecisionAtK(["returns-v2", "returns-v2"], ranked, 3)).toMatchObject({
      score: 1 / 2,
      evidence: { expectedDocumentVersionIds: ["returns-v2"] },
    });
  });

  it("matches exact document versions and scores zero when labeled sources are missed", () => {
    expect(scoreRetrievalPrecisionAtK(["returns-v1"], [returns], 5)).toMatchObject({
      status: "scored",
      score: 0,
      evidence: { irrelevantDocumentVersionIds: ["returns-v2"] },
    });
    expect(scoreRetrievalPrecisionAtK(expected, [], 5)).toMatchObject({
      status: "scored",
      score: 0,
      evidence: { retrievedDocumentVersionIds: [], missedDocumentVersionIds: expected },
    });
  });

  it("distinguishes unlabeled inputs and cases explicitly expecting zero relevant sources", () => {
    expect(scoreRetrievalPrecisionAtK(null, ranked, 5)).toMatchObject({
      status: "unscored",
      score: null,
      reason: "unlabeled",
      evidence: { irrelevantDocumentVersionIds: null },
    });
    expect(scoreRetrievalPrecisionAtK([], [returns], 5)).toMatchObject({
      status: "scored",
      score: 0,
      evidence: { irrelevantDocumentVersionIds: ["returns-v2"] },
    });
    expect(scoreRetrievalPrecisionAtK([], [], 5)).toMatchObject({
      status: "unscored",
      score: null,
      reason: "no_relevant_sources_and_no_results",
    });
  });

  it.each([0, -1, 1.5])("rejects invalid cutoff %s", (topK) => {
    expect(() => scoreRetrievalPrecisionAtK(expected, ranked, topK)).toThrow(RangeError);
  });
});

describe("retrieval precision summary", () => {
  it("averages scores equally and counts unscored, failed, and unstarted cases separately", () => {
    expect(
      summarizeRetrievalPrecisionAtK(5, [
        scoreRetrievalPrecisionAtK(expected, [returns, duplicate], 5),
        scoreRetrievalPrecisionAtK(expected, ranked, 5),
        scoreRetrievalPrecisionAtK([], ranked, 5),
        scoreRetrievalPrecisionAtK(null, ranked, 5),
        scoreRetrievalPrecisionAtK([], [], 5),
        { status: "execution_failed" },
        { status: "not_run" },
      ]),
    ).toEqual({
      topK: 5,
      precision: (1 + 2 / 3) / 3,
      coverage: 3 / 7,
      totalCases: 7,
      scoredCases: 3,
      unlabeledCases: 1,
      emptyCases: 1,
      executionFailures: 1,
      notRunCases: 1,
    });
  });

  it("returns unavailable precision without valid scores and rejects mixed cutoffs", () => {
    expect(summarizeRetrievalPrecisionAtK(5, [])).toMatchObject({
      precision: null,
      coverage: null,
    });
    expect(
      summarizeRetrievalPrecisionAtK(5, [scoreRetrievalPrecisionAtK([], [], 5)]),
    ).toMatchObject({ precision: null, coverage: 0 });
    expect(() =>
      summarizeRetrievalPrecisionAtK(5, [scoreRetrievalPrecisionAtK(expected, ranked, 3)]),
    ).toThrow(RangeError);
  });
});
