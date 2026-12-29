import { minimumSimilarity, versionChunking } from "../pipelines/versions";
import { Facts } from "../ui/display";
import { formatCount, modelLabel, plural } from "../ui/format";
import type { LabeledRun } from "./comparison-runs";

type Setting = {
  label: string;
  value: (run: LabeledRun) => string | number;
  /** Use when two different settings share the same displayed value. */
  identity?: (run: LabeledRun) => string | undefined;
};

const settings: Setting[] = [
  { label: "Top K", value: (run) => run.topK },
  { label: "Chunking", value: ({ configuration }) => versionChunking(configuration) },
  { label: "Minimum similarity", value: ({ configuration }) => minimumSimilarity(configuration) },
  {
    label: "Generation model",
    value: ({ configuration }) => modelLabel(configuration.generation?.model),
  },
  {
    label: "Embedding model",
    value: ({ configuration: { embedding } }) =>
      embedding
        ? `${embedding.model}, ${formatCount(embedding.dimensions)} dimensions`
        : "Unavailable",
  },
  {
    label: "Prompt instructions",
    value: ({ configuration: { prompt } }) =>
      prompt ? (prompt.customInstructions ? "Custom" : "Default") : "Unavailable",
    identity: ({ configuration: { prompt } }) => prompt?.customInstructions,
  },
  {
    label: "Index version",
    value: ({ indexVersionId }) => indexVersionId.slice(0, 8),
    identity: ({ indexVersionId }) => indexVersionId,
  },
];

export function ComparisonConfiguration({
  runs,
  baseline,
  dataset,
  caseCount,
  onChangeVersions,
}: {
  runs: LabeledRun[];
  baseline: LabeledRun;
  dataset?: string;
  caseCount?: number;
  onChangeVersions?: () => void;
}) {
  return (
    <>
      <div className="panel">
        <Facts
          layout="triple"
          items={[
            [
              "Dataset, locked after the first run",
              (dataset ?? "Unavailable") +
                (caseCount === undefined ? "" : ", " + plural(caseCount, "case")),
            ],
            ["Judge model", modelLabel(runs[0].judgeModel)],
            ["Concurrent cases", runs[0].concurrency],
          ]}
        />
      </div>
      <section className="table-frame" aria-label="Pipeline settings">
        <div className="table-title split-row">
          <h2>Pipeline settings</h2>
          <button
            className="button"
            type="button"
            disabled={!onChangeVersions}
            onClick={onChangeVersions}
          >
            Change pipeline versions
          </button>
        </div>
        <table className="data-table roomy equal">
          <thead>
            <tr>
              <th scope="col">Setting</th>
              {runs.map((run) => (
                <th scope="col" key={run.runId}>
                  {run.name}
                  {run.isBaseline && " (baseline)"}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {settings.map(({ label, value, identity = value }) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                {runs.map((run) => {
                  const changed = identity(run) !== identity(baseline);
                  return (
                    <td key={run.runId}>
                      {changed ? <strong>{value(run)}</strong> : value(run)}
                      {changed && <small>Changed from baseline</small>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
