import { outcomeLabel, scoringLabel } from "./drafts";
import type { CaseInput } from "./types";

export type CaseRow<T extends CaseInput = CaseInput> = {
  key: string;
  position: number;
  testCase: T;
  needsAttention?: boolean;
};

export function CaseTable({
  rows,
  selectedKey,
  disabled,
  onSelect,
}: {
  rows: CaseRow[];
  selectedKey?: string;
  disabled?: boolean;
  onSelect: (key: string) => void;
}) {
  return (
    <div className="table-frame wide">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Question</th>
            <th scope="col">Expected</th>
            <th scope="col">Scoring</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, position, testCase, needsAttention }) => (
            <tr key={key} className={key === selectedKey ? "selected" : undefined}>
              <th scope="row">
                <button
                  className="row-button"
                  type="button"
                  aria-pressed={key === selectedKey}
                  disabled={disabled}
                  onClick={() => onSelect(key)}
                >
                  {testCase.question.trim() || "Untitled question"}
                  <small>
                    Case {position}
                    {testCase.category ? ", " + testCase.category : ""}
                  </small>
                  {needsAttention && <small className="danger-text">Needs attention</small>}
                </button>
              </th>
              <td>{outcomeLabel(testCase.expectedOutcome)}</td>
              <td>{scoringLabel(testCase.scoringConfig)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
