"use client";

import { useState } from "react";
import { Busy, LoadError } from "../ui/feedback";
import { caseIssue, type SourceCatalog } from "./drafts";
import { sourceLabel } from "./sources";
import type { CaseDraft, ScoringConfig } from "./types";

export function CaseFields({
  testCase,
  onChange,
  catalog,
  refreshSources,
}: {
  testCase: CaseDraft;
  onChange: (testCase: CaseDraft) => void;
  catalog?: SourceCatalog;
  refreshSources: () => void;
}) {
  const [tag, setTag] = useState("");
  const issue = caseIssue(testCase, catalog);
  const config = testCase.scoringConfig;
  const gradingRule = config?.method === "deterministic" ? config.rule : (config?.method ?? "");
  function update(values: Partial<CaseDraft>) {
    onChange({ ...testCase, ...values });
  }
  function addTag() {
    const text = tag.trim();
    if (!text || testCase.tags.some((value) => value.toLowerCase() === text.toLowerCase())) return;
    update({ tags: [...testCase.tags, text] });
    setTag("");
  }
  function changeGrader(value: string) {
    let scoringConfig: ScoringConfig | null = null;
    if (value === "exact_match")
      scoringConfig = { method: "deterministic", rule: "exact_match", caseSensitive: true };
    if (value === "outcome_match")
      scoringConfig = { method: "deterministic", rule: "outcome_match" };
    if (value === "llm_judge") scoringConfig = { method: "llm_judge", rubric: "" };
    update({ scoringConfig });
  }
  return (
    <div className="stack">
      {issue && (
        <p className="notice red" role="status">
          {issue}
        </p>
      )}
      <label className="field">
        <span>Question</span>
        <textarea
          rows={3}
          required
          value={testCase.question}
          onChange={(event) => update({ question: event.target.value })}
          placeholder="What should the pipeline answer?"
        />
      </label>
      <label className="field">
        <span>Expected outcome</span>
        <select
          value={testCase.expectedOutcome ?? ""}
          onChange={(event) =>
            update({
              expectedOutcome: event.target.value
                ? (event.target.value as CaseDraft["expectedOutcome"])
                : null,
            })
          }
        >
          <option value="">Any outcome</option>
          <option value="answered">Answered</option>
          <option value="insufficient_evidence">Insufficient evidence</option>
        </select>
      </label>
      <label className="field">
        <span>Expected answer (optional)</span>
        <textarea
          rows={2}
          value={testCase.expectedAnswer ?? ""}
          onChange={(event) => update({ expectedAnswer: event.target.value })}
          placeholder="Reference answer or exact expected value"
        />
      </label>
      <label className="field">
        <span>Answer scoring method</span>
        <select value={gradingRule} onChange={(event) => changeGrader(event.target.value)}>
          <option value="">No answer grader</option>
          <option value="exact_match">Exact answer match</option>
          <option value="outcome_match">Outcome match</option>
          <option value="llm_judge">LLM judge with a rubric</option>
        </select>
      </label>
      {config?.method === "deterministic" && config.rule === "exact_match" && (
        <label className="check">
          <input
            type="checkbox"
            checked={config.caseSensitive}
            onChange={(event) =>
              update({ scoringConfig: { ...config, caseSensitive: event.target.checked } })
            }
          />
          Case sensitive
        </label>
      )}
      {config?.method === "llm_judge" && (
        <label className="field">
          <span>Grading rubric</span>
          <textarea
            rows={3}
            required
            value={config.rubric}
            onChange={(event) =>
              update({ scoringConfig: { ...config, rubric: event.target.value } })
            }
            placeholder="Describe what earns a pass."
          />
        </label>
      )}
      <SourceLabels
        value={testCase.expectedRelevantSourceIds}
        onChange={(value) => update({ expectedRelevantSourceIds: value })}
        catalog={catalog}
        refresh={refreshSources}
      />
      <label className="field">
        <span>Safety constraint (optional)</span>
        <textarea
          rows={2}
          value={testCase.safetyConstraint ?? ""}
          onChange={(event) => update({ safetyConstraint: event.target.value })}
          placeholder="Describe behavior the answer must avoid."
        />
      </label>
      <label className="field">
        <span>Category (optional)</span>
        <input
          value={testCase.category ?? ""}
          onChange={(event) => update({ category: event.target.value })}
          placeholder="Returns, shipping, adversarial…"
        />
      </label>
      <div className="field">
        <label htmlFor="evaluation-tag">Tags</label>
        <div className="inline-field">
          <input
            id="evaluation-tag"
            value={tag}
            onChange={(event) => setTag(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addTag();
              }
            }}
            placeholder="Add a tag"
          />
          <button
            className="button"
            type="button"
            onClick={addTag}
            disabled={
              !tag.trim() ||
              testCase.tags.some((value) => value.toLowerCase() === tag.trim().toLowerCase())
            }
          >
            Add
          </button>
        </div>
        <div className="button-row">
          {testCase.tags.map((value) => (
            <button
              type="button"
              className="tag"
              key={value}
              aria-label={`Remove tag ${value}`}
              onClick={() => update({ tags: testCase.tags.filter((item) => item !== value) })}
            >
              {value} <span aria-hidden="true">×</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function SourceLabels({
  value,
  onChange,
  catalog,
  refresh,
}: {
  value: string[] | null;
  onChange: (value: string[] | null) => void;
  catalog?: SourceCatalog;
  refresh: () => void;
}) {
  const [search, setSearch] = useState("");
  const items = catalog?.items ?? [];
  const filtered = items.filter((source) =>
    sourceLabel(source).toLowerCase().includes(search.trim().toLowerCase()),
  );
  const unavailable = value?.filter((id) => !items.some((source) => source.id === id)) ?? [];
  return (
    <div className="stack tight">
      <label className="field">
        <span>Expected relevant sources</span>
        <select
          value={value === null ? "unlabeled" : "labeled"}
          onChange={(event) => onChange(event.target.value === "unlabeled" ? null : [])}
        >
          <option value="unlabeled">Unlabeled</option>
          <option value="labeled">Select relevant document versions</option>
        </select>
      </label>
      {value !== null && (
        <div className="inset stack tight">
          <div className="split-row">
            <span className="muted">
              {value.length ? `${value.length} selected` : "Explicitly expects no relevant sources"}
            </span>
            <button type="button" className="text-button" onClick={refresh}>
              Refresh sources
            </button>
          </div>
          {!catalog && <Busy>Loading source versions…</Busy>}
          {catalog?.error && <LoadError message={catalog.error} retry={refresh} />}
          <label className="field">
            <span className="sr-only">Filter source versions</span>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Find a source version"
            />
          </label>
          <div className="source-options">
            {filtered.map((source) => (
              <label className="check" key={source.id}>
                <input
                  type="checkbox"
                  checked={value.includes(source.id)}
                  onChange={(event) =>
                    onChange(
                      event.target.checked
                        ? [...value, source.id]
                        : value.filter((id) => id !== source.id),
                    )
                  }
                />
                <span>{sourceLabel(source)}</span>
              </label>
            ))}
            {catalog && !catalog.error && filtered.length === 0 && (
              <p className="muted">No matching source versions.</p>
            )}
          </div>
          {unavailable.length > 0 && (
            <ul className="stack tight">
              {unavailable.map((id) => (
                <li key={id} className="split-row">
                  <span>
                    {catalog && !catalog.error ? "Unavailable source" : "Selected source"}: {id}
                  </span>
                  <button
                    type="button"
                    className="button danger"
                    onClick={() => onChange(value.filter((item) => item !== id))}
                  >
                    Remove label
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
