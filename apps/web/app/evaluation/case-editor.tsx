"use client";

import { useState, type FormEvent } from "react";
import { LoadError } from "../knowledge-base/feedback";
import { jsonRequest, request } from "../knowledge-base/api";
import { useAction } from "../knowledge-base/use-api";
import { sourceLabel } from "./sources";
import type {
  CaseDraft,
  CaseInput,
  DatasetVersion,
  EvaluationSource,
  ScoringConfig,
  TestCase,
} from "./types";

export type SourceCatalog = { items: EvaluationSource[]; error?: string };

export function scoringLabel(config: ScoringConfig | null) {
  if (!config) return "No answer grader";
  if (config.method === "llm_judge") return "LLM judge";
  return config.rule === "exact_match" ? "Exact answer match" : "Outcome match";
}

function newCase(): CaseDraft {
  return {
    draftKey: crypto.randomUUID(),
    question: "",
    expectedAnswer: null,
    expectedOutcome: null,
    expectedRelevantSourceIds: null,
    category: null,
    tags: [],
    scoringConfig: null,
    safetyConstraint: null,
  };
}

function copyCase(testCase: TestCase): CaseDraft {
  const {
    id,
    caseId,
    question,
    expectedAnswer,
    expectedOutcome,
    expectedRelevantSourceIds,
    category,
    tags,
    scoringConfig,
    safetyConstraint,
  } = testCase;
  return {
    draftKey: id,
    caseId,
    question,
    expectedAnswer,
    expectedOutcome,
    expectedRelevantSourceIds,
    category,
    tags,
    scoringConfig,
    safetyConstraint,
  };
}

function caseIssue(testCase: CaseDraft, catalog?: SourceCatalog) {
  if (!testCase.question.trim()) return "Add a question.";
  const { scoringConfig, expectedAnswer, expectedOutcome, expectedRelevantSourceIds } = testCase;
  if (scoringConfig?.method === "deterministic") {
    if (scoringConfig.rule === "exact_match" && !expectedAnswer?.trim())
      return "Exact match requires an expected answer.";
    if (scoringConfig.rule === "outcome_match" && !expectedOutcome)
      return "Outcome match requires an expected outcome.";
  }
  if (scoringConfig?.method === "llm_judge" && !scoringConfig.rubric.trim())
    return "Enter the grading rubric.";
  if (
    catalog &&
    !catalog.error &&
    expectedRelevantSourceIds?.some((id) => !catalog.items.some((source) => source.id === id))
  ) {
    return "Remove or replace unavailable source labels.";
  }
}

function publicationCase(draft: CaseDraft): CaseInput {
  const {
    caseId,
    question,
    expectedAnswer,
    expectedOutcome,
    expectedRelevantSourceIds,
    category,
    tags,
    scoringConfig,
    safetyConstraint,
  } = draft;
  return {
    caseId,
    question: question.trim(),
    expectedAnswer: expectedAnswer?.trim() || null,
    expectedOutcome,
    expectedRelevantSourceIds,
    category: category?.trim() || null,
    tags,
    scoringConfig:
      scoringConfig?.method === "llm_judge"
        ? { ...scoringConfig, rubric: scoringConfig.rubric.trim() }
        : scoringConfig,
    safetyConstraint: safetyConstraint?.trim() || null,
  };
}

export function DraftEditor({
  versionsPath,
  baseVersion,
  cases,
  catalog,
  refreshSources,
  onCancel,
  onPublished,
}: {
  versionsPath: string;
  baseVersion?: DatasetVersion;
  cases: TestCase[];
  catalog?: SourceCatalog;
  refreshSources: () => void;
  onCancel: () => void;
  onPublished: (version: DatasetVersion) => void;
}) {
  const [drafts, setDrafts] = useState<CaseDraft[]>(() =>
    cases.length ? cases.map(copyCase) : [newCase()],
  );
  const [selectedKey, setSelectedKey] = useState("");
  const action = useAction();
  const selected = drafts.find(({ draftKey }) => draftKey === selectedKey) ?? drafts[0];
  const invalidCount = drafts.filter((draft) => caseIssue(draft, catalog)).length;

  function addCase() {
    const draft = newCase();
    setDrafts((previous) => [...previous, draft]);
    setSelectedKey(draft.draftKey);
  }

  function changeCase(updated: CaseDraft) {
    setDrafts((previous) =>
      previous.map((item) => (item.draftKey === updated.draftKey ? updated : item)),
    );
  }

  function moveCase(offset: number) {
    if (!selected) return;
    setDrafts((previous) => {
      const index = previous.findIndex(({ draftKey }) => draftKey === selected.draftKey);
      const next = [...previous];
      const [item] = next.splice(index, 1);
      next.splice(index + offset, 0, item);
      return next;
    });
  }

  function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (invalidCount > 0) return;
    void action.run("publish", async () => {
      const version = await request<DatasetVersion>(
        versionsPath,
        jsonRequest("POST", {
          baseVersionId: baseVersion?.id,
          cases: drafts.map(publicationCase),
        }),
      );
      onPublished(version);
      return `Dataset version ${version.version} published.`;
    });
  }

  return (
    <form className="retrieval-card pipeline-card evaluation-draft" onSubmit={publish}>
      <div className="section-heading">
        <div>
          <h3>
            {baseVersion ? `New version from v${baseVersion.version}` : "Create first version"}
          </h3>
          <p className="muted">Changes are saved as a new snapshot when you publish.</p>
        </div>
        <button className="button" type="button" onClick={onCancel} disabled={!!action.pending}>
          Cancel draft
        </button>
      </div>
      <fieldset className="evaluation-draft-fields" disabled={!!action.pending}>
        <div className="evaluation-draft-layout">
          <div className="evaluation-case-picker">
            <div className="section-heading">
              <h4>
                {drafts.length} {drafts.length === 1 ? "case" : "cases"}
              </h4>
              <button className="text-button" type="button" onClick={addCase}>
                + Add case
              </button>
            </div>
            <ul className="collection-list evaluation-draft-list">
              {drafts.map((draft, index) => (
                <li key={draft.draftKey}>
                  <button
                    type="button"
                    aria-pressed={selected?.draftKey === draft.draftKey}
                    onClick={() => setSelectedKey(draft.draftKey)}
                  >
                    <span className="evaluation-case-number">{index + 1}</span>
                    <span>
                      {draft.question.trim() || "Untitled question"}
                      {caseIssue(draft, catalog) && (
                        <small className="danger-text">Needs attention</small>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          {selected ? (
            <div className="evaluation-case-form">
              <div className="section-heading">
                <h4>Edit case {drafts.indexOf(selected) + 1}</h4>
                <div className="button-row">
                  <button
                    className="button"
                    type="button"
                    disabled={drafts.indexOf(selected) === 0}
                    onClick={() => moveCase(-1)}
                  >
                    Move up
                  </button>
                  <button
                    className="button"
                    type="button"
                    disabled={drafts.indexOf(selected) === drafts.length - 1}
                    onClick={() => moveCase(1)}
                  >
                    Move down
                  </button>
                  <button
                    className="text-button danger-text"
                    type="button"
                    onClick={() =>
                      setDrafts((previous) =>
                        previous.filter(({ draftKey }) => draftKey !== selected.draftKey),
                      )
                    }
                  >
                    Remove
                  </button>
                </div>
              </div>
              <CaseFields
                key={selected.draftKey}
                testCase={selected}
                onChange={changeCase}
                catalog={catalog}
                refreshSources={refreshSources}
              />
            </div>
          ) : (
            <div className="source-empty">
              <p>No cases in this draft.</p>
              <span>Add a case to define a test question.</span>
            </div>
          )}
        </div>
      </fieldset>
      {invalidCount > 0 && (
        <p className="danger-text evaluation-form-hint">
          {invalidCount} {invalidCount === 1 ? "case needs" : "cases need"} attention before
          publication.
        </p>
      )}
      <div className="button-row">
        <button
          className="button primary"
          type="submit"
          disabled={!!action.pending || invalidCount > 0}
        >
          {action.pending ? "Publishing…" : "Publish version"}
        </button>
      </div>
    </form>
  );
}

function CaseFields({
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
    <div className="retrieval-form">
      <label className="retrieval-field">
        Question
        <textarea
          rows={3}
          required
          value={testCase.question}
          onChange={(event) => update({ question: event.target.value })}
          placeholder="What should the pipeline answer?"
        />
      </label>
      <label className="retrieval-field">
        Expected outcome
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
      <label className="retrieval-field">
        Expected answer (optional)
        <textarea
          rows={2}
          value={testCase.expectedAnswer ?? ""}
          onChange={(event) => update({ expectedAnswer: event.target.value })}
          placeholder="Reference answer or exact expected value"
        />
      </label>
      <label className="retrieval-field">
        Answer scoring method
        <select value={gradingRule} onChange={(event) => changeGrader(event.target.value)}>
          <option value="">No answer grader</option>
          <option value="exact_match">Deterministic · Exact answer match</option>
          <option value="outcome_match">Deterministic · Outcome match</option>
          <option value="llm_judge">LLM judge · Rubric</option>
        </select>
      </label>
      {config?.method === "deterministic" && config.rule === "exact_match" && (
        <label className="evaluation-checkbox">
          <input
            type="checkbox"
            checked={config.caseSensitive}
            onChange={(event) =>
              update({ scoringConfig: { ...config, caseSensitive: event.target.checked } })
            }
          />{" "}
          Case sensitive
        </label>
      )}
      {config?.method === "llm_judge" && (
        <label className="retrieval-field">
          Grading rubric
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
      <label className="retrieval-field">
        Safety constraint (optional)
        <textarea
          rows={2}
          value={testCase.safetyConstraint ?? ""}
          onChange={(event) => update({ safetyConstraint: event.target.value })}
          placeholder="Describe behavior the answer must avoid."
        />
      </label>
      <label className="retrieval-field">
        Category (optional)
        <input
          value={testCase.category ?? ""}
          onChange={(event) => update({ category: event.target.value })}
          placeholder="Returns, shipping, adversarial…"
        />
      </label>
      <div className="retrieval-field">
        <label htmlFor="evaluation-tag">Tags</label>
        <div className="evaluation-tag-input">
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
        <div className="evaluation-tags">
          {testCase.tags.map((value) => (
            <button
              type="button"
              className="evaluation-tag"
              key={value}
              aria-label={`Remove tag ${value}`}
              onClick={() => update({ tags: testCase.tags.filter((item) => item !== value) })}
            >
              {value} <span aria-hidden="true">×</span>
            </button>
          ))}
        </div>
      </div>
      {caseIssue(testCase, catalog) && (
        <p className="evaluation-form-hint danger-text">{caseIssue(testCase, catalog)}</p>
      )}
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
    <div className="evaluation-source-labels">
      <label className="retrieval-field">
        Expected relevant sources
        <select
          value={value === null ? "unlabeled" : "labeled"}
          onChange={(event) => onChange(event.target.value === "unlabeled" ? null : [])}
        >
          <option value="unlabeled">Unlabeled</option>
          <option value="labeled">Select relevant document versions</option>
        </select>
      </label>
      {value !== null && (
        <>
          <div className="section-heading evaluation-source-heading">
            <span className="muted">
              {value.length ? `${value.length} selected` : "Explicitly expects no relevant sources"}
            </span>
            <button type="button" className="text-button" onClick={refresh}>
              Refresh sources
            </button>
          </div>
          {!catalog && (
            <p role="status" className="muted">
              Loading source versions…
            </p>
          )}
          {catalog?.error && <LoadError message={catalog.error} retry={refresh} />}
          <label className="retrieval-field">
            <span className="sr-only">Filter source versions</span>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Find a source version"
            />
          </label>
          <div className="evaluation-source-options">
            {filtered.map((source) => (
              <label className="evaluation-checkbox" key={source.id}>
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
            <ul className="evaluation-unavailable-sources">
              {unavailable.map((id) => (
                <li key={id}>
                  <span>
                    {catalog && !catalog.error ? "Unavailable source" : "Selected source"} · {id}
                  </span>
                  <button
                    type="button"
                    className="text-button danger-text"
                    onClick={() => onChange(value.filter((item) => item !== id))}
                  >
                    Remove label
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
