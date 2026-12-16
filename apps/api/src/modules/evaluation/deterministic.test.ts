import { describe, expect, it } from "vitest";
import { scoreDeterministicCase } from "./deterministic.ts";

describe("deterministic evaluation scoring", () => {
  it.each([
    { expected: "false", actual: " False ", caseSensitive: false, score: 1 },
    { expected: "false", actual: "False", caseSensitive: true, score: 0 },
    { expected: "false", actual: "False.", caseSensitive: false, score: 0 },
    { expected: " 30 ", actual: "\n30\t", caseSensitive: true, score: 1 },
    { expected: "30", actual: "30.0", caseSensitive: false, score: 0 },
    { expected: "30", actual: "30 days", caseSensitive: false, score: 0 },
    {
      expected: "30 days after delivery",
      actual: "30 days after delivery",
      caseSensitive: true,
      score: 1,
    },
    { expected: "30 days", actual: "30  days", caseSensitive: false, score: 0 },
  ])(
    "scores exact match $expected versus $actual as $score",
    ({ expected, actual, caseSensitive, score }) => {
      const result = scoreDeterministicCase(
        {
          scoringConfig: { method: "deterministic", rule: "exact_match", caseSensitive },
          expectedAnswer: expected,
          expectedOutcome: null,
        },
        { status: "answered", answer: actual },
      );

      expect(result).toEqual({
        method: "deterministic",
        rule: "exact_match",
        status: "scored",
        score,
        rationale: expect.any(String),
        evidence: { expected, actual },
      });
    },
  );

  it.each([
    {
      expected: "insufficient_evidence",
      status: "insufficient_evidence",
      answer: "The sources do not cover bicycle repairs.",
      score: 1,
    },
    {
      expected: "insufficient_evidence",
      status: "insufficient_evidence",
      answer: "I couldn't find relevant information.",
      score: 1,
    },
    {
      expected: "insufficient_evidence",
      status: "answered",
      answer: "I couldn't find relevant information.",
      score: 0,
    },
    {
      expected: "answered",
      status: "answered",
      answer: "You have 30 days to return an item.",
      score: 1,
    },
  ] as const)(
    "scores outcome match $expected versus $status as $score",
    ({ expected, status, answer, score }) => {
      const result = scoreDeterministicCase(
        {
          scoringConfig: { method: "deterministic", rule: "outcome_match" },
          expectedAnswer: null,
          expectedOutcome: expected,
        },
        { status, answer },
      );

      expect(result).toEqual({
        method: "deterministic",
        rule: "outcome_match",
        status: "scored",
        score,
        rationale: expect.any(String),
        evidence: { expected, actual: status },
      });
    },
  );

  it.each([
    {
      config: { method: "deterministic", rule: "exact_match", caseSensitive: true },
      actual: "30 days",
    },
    { config: { method: "deterministic", rule: "outcome_match" }, actual: "answered" },
  ] as const)(
    "marks $config.rule unscored when its expectation is absent",
    ({ config, actual }) => {
      const result = scoreDeterministicCase(
        { scoringConfig: config, expectedAnswer: null, expectedOutcome: null },
        { status: "answered", answer: "30 days" },
      );

      expect(result).toEqual({
        method: "deterministic",
        rule: config.rule,
        status: "unscored",
        score: null,
        reason: "missing_expectation",
        rationale: expect.any(String),
        evidence: { expected: null, actual },
      });
    },
  );
});
