"use client";

import { useState, type ReactNode } from "react";
import { Facts, Identifiers } from "../ui/display";
import { EmptyState } from "../ui/feedback";
import { CaseTable } from "./case-table";
import { useCategoryFilter } from "./category-filter";
import { outcomeLabel, scoringLabel, type SourceCatalog } from "./drafts";
import { sourceLabel } from "./sources";
import type { TestCase } from "./types";

export function PublishedCases({
  cases,
  catalog,
  actions,
}: {
  cases: TestCase[];
  catalog?: SourceCatalog;
  actions: ReactNode;
}) {
  const [selectedId, setSelectedId] = useState("");
  const rows = cases.map((testCase, index) => ({
    key: testCase.id,
    position: index + 1,
    testCase,
  }));
  const { visible, filter } = useCategoryFilter(rows);
  const selected = visible.find(({ key }) => key === selectedId) ?? visible[0];

  return (
    <>
      <div className="split-row">
        {filter}
        <div className="button-row">{actions}</div>
      </div>
      {selected ? (
        <div className="columns">
          <CaseTable rows={visible} selectedKey={selected.key} onSelect={setSelectedId} />
          <CaseDetails
            testCase={selected.testCase}
            position={selected.position}
            catalog={catalog}
          />
        </div>
      ) : (
        <EmptyState title="No test cases in this version">
          Start a new version to add questions.
        </EmptyState>
      )}
    </>
  );
}

function CaseDetails({
  testCase,
  position,
  catalog,
}: {
  testCase: TestCase;
  position: number;
  catalog?: SourceCatalog;
}) {
  const { category, expectedAnswer, scoringConfig, tags } = testCase;
  const rubric = scoringConfig?.method === "llm_judge" ? scoringConfig.rubric : undefined;
  const exact =
    scoringConfig?.method === "deterministic" && scoringConfig.rule === "exact_match"
      ? scoringConfig
      : undefined;

  return (
    <section className="panel sticky" aria-label="Test case details">
      <p className="hint">
        Case {position}
        {category ? ", " + category : ""}
      </p>
      <h2 className="case-question">{testCase.question}</h2>
      <div className="stack plain-facts">
        <Facts
          layout="single"
          items={[
            ["Expected outcome", outcomeLabel(testCase.expectedOutcome)],
            ["Expected answer", expectedAnswer ?? "Unspecified"],
            ["Scoring", scoringLabel(scoringConfig)],
            ...(rubric ? [["Grading rubric", rubric] as [string, ReactNode]] : []),
            ...(exact
              ? [
                  ["Case sensitivity", exact.caseSensitive ? "Sensitive" : "Insensitive"] as [
                    string,
                    ReactNode,
                  ],
                ]
              : []),
            [
              "Expected sources",
              <ExpectedSources
                key="sources"
                labels={testCase.expectedRelevantSourceIds}
                catalog={catalog}
              />,
            ],
            ["Safety constraint", testCase.safetyConstraint ?? "Unspecified"],
            ...(tags.length
              ? [
                  [
                    "Tags",
                    <span className="button-row" key="tags">
                      {tags.map((tag) => (
                        <span className="tag" key={tag}>
                          {tag}
                        </span>
                      ))}
                    </span>,
                  ] as [string, ReactNode],
                ]
              : []),
          ]}
        />
        <Identifiers
          items={[
            ["Case", testCase.caseId],
            ["Snapshot", testCase.id],
          ]}
        />
      </div>
    </section>
  );
}

function ExpectedSources({
  labels,
  catalog,
}: {
  labels: string[] | null;
  catalog?: SourceCatalog;
}) {
  if (labels === null) return "Unlabeled";
  if (labels.length === 0) return "No relevant sources";
  return (
    <ul>
      {labels.map((id) => {
        const source = catalog?.items.find((item) => item.id === id);
        return (
          <li key={id}>
            {source
              ? sourceLabel(source)
              : (catalog && !catalog.error ? "Unavailable source: " : "") + id}
          </li>
        );
      })}
    </ul>
  );
}
