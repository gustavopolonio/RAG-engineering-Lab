"use client";

import { useState } from "react";
import { jsonRequest, request } from "../knowledge-base/api";
import { useAction } from "../knowledge-base/use-api";
import { EmptyState } from "../ui/feedback";
import { CaseFields } from "./case-fields";
import { CaseTable } from "./case-table";
import { useCategoryFilter } from "./category-filter";
import { caseIssue, copyCase, newCase, publicationCase, type SourceCatalog } from "./drafts";
import type { CaseDraft, DatasetVersion, TestCase } from "./types";

export function DraftEditor({
  versionsPath,
  baseVersion,
  nextVersion,
  cases,
  catalog,
  refreshSources,
  onCancel,
  onPublished,
}: {
  versionsPath: string;
  baseVersion?: DatasetVersion;
  nextVersion: number;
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
  const rows = drafts.map((testCase, index) => ({
    key: testCase.draftKey,
    position: index + 1,
    testCase,
    needsAttention: !!caseIssue(testCase, catalog),
  }));
  const { visible, showAll, filter } = useCategoryFilter(rows);
  // A new category can move the edited case out of the filter, so look in every case first.
  const selected = rows.find(({ key }) => key === selectedKey) ?? visible[0];
  const invalidCount = rows.filter(({ needsAttention }) => needsAttention).length;

  function addCase() {
    const draft = newCase();
    setDrafts((previous) => [...previous, draft]);
    setSelectedKey(draft.draftKey);
    showAll();
  }

  function changeCase(updated: CaseDraft) {
    setSelectedKey(updated.draftKey);
    setDrafts((previous) =>
      previous.map((item) => (item.draftKey === updated.draftKey ? updated : item)),
    );
  }

  function moveCase(key: string, offset: number) {
    setSelectedKey(key);
    setDrafts((previous) => {
      const index = previous.findIndex(({ draftKey }) => draftKey === key);
      const next = [...previous];
      const [item] = next.splice(index, 1);
      next.splice(index + offset, 0, item);
      return next;
    });
  }

  function publish() {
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
    <fieldset className="stack" disabled={!!action.pending}>
      <div className="split-row">
        {filter}
        <div className="button-row">
          <button className="button" type="button" onClick={addCase}>
            Add case
          </button>
          <button className="button" type="button" onClick={onCancel}>
            Cancel draft
          </button>
          <button
            className="button primary"
            type="button"
            disabled={invalidCount > 0}
            onClick={publish}
          >
            {action.pending ? "Publishing…" : `Publish version ${nextVersion}`}
          </button>
        </div>
      </div>
      <p className="notice blue">
        {baseVersion
          ? `You are editing a draft of version ${nextVersion}. Version ${baseVersion.version} stays as it is, and nothing is saved until you publish.`
          : "You are editing the first version. Nothing is saved until you publish."}
      </p>
      {invalidCount > 0 && (
        <p className="notice red" role="status">
          {invalidCount} {invalidCount === 1 ? "case needs" : "cases need"} attention before
          publication.
        </p>
      )}
      {selected ? (
        <div className="columns">
          <CaseTable rows={visible} selectedKey={selected.key} onSelect={setSelectedKey} />
          <section className="panel sticky" aria-label="Edit test case">
            <h2 className="case-question">Edit case {selected.position}</h2>
            <div className="stack">
              <div className="button-row">
                <button
                  className="button"
                  type="button"
                  disabled={selected.position === 1}
                  onClick={() => moveCase(selected.key, -1)}
                >
                  Move up
                </button>
                <button
                  className="button"
                  type="button"
                  disabled={selected.position === rows.length}
                  onClick={() => moveCase(selected.key, 1)}
                >
                  Move down
                </button>
                <button
                  className="button danger"
                  type="button"
                  onClick={() =>
                    setDrafts((previous) =>
                      previous.filter(({ draftKey }) => draftKey !== selected.key),
                    )
                  }
                >
                  Remove case
                </button>
              </div>
              <CaseFields
                key={selected.key}
                testCase={selected.testCase}
                onChange={changeCase}
                catalog={catalog}
                refreshSources={refreshSources}
              />
            </div>
          </section>
        </div>
      ) : (
        <EmptyState title="No cases in this draft">
          Add a case to define a test question.
        </EmptyState>
      )}
    </fieldset>
  );
}
