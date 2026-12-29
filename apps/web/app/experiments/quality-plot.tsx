import { formatPercent } from "../ui/format";
import type { ComparisonMetric } from "./comparison-metrics";
import type { LabeledRun } from "./comparison-runs";

const pointCenter = 38;

function axis(values: number[]) {
  const lowest = Math.min(1, ...values);
  const start = Math.min(0.8, Math.floor(lowest * 10) / 10);
  const step = 1 - start > 0.6 ? 0.2 : 0.1;
  const ticks: number[] = [];
  for (let tick = 1; tick > start - 0.001; tick -= step) ticks.unshift(Math.max(0, tick));
  const first = Math.min(start, ticks[0]);
  return { ticks, position: (value: number) => ((value - first) / (1 - first)) * 100 };
}

/** Spreads points that would cover each other above and below the line. */
function verticalOffsets(positions: number[]) {
  const offsets = positions.map(() => 0);
  const order = positions.map((_, index) => index).sort((a, b) => positions[a] - positions[b]);
  let group: number[] = [];
  function place() {
    const gap = Math.min(18, 54 / Math.max(1, group.length - 1));
    group.forEach((item, index) => {
      offsets[item] = (index - (group.length - 1) / 2) * gap;
    });
  }
  for (const index of order) {
    const previous = group.at(-1);
    if (previous !== undefined && positions[index] - positions[previous] > 3) {
      place();
      group = [];
    }
    group.push(index);
  }
  place();
  return offsets;
}

export function QualityPlot({
  runs,
  metrics,
  reviewed,
}: {
  runs: LabeledRun[];
  metrics: ComparisonMetric[];
  reviewed: boolean;
}) {
  const rows = metrics.map((metric) => ({
    metric,
    points: runs.flatMap((run) => {
      const value = run.summary && metric.value(run.summary, reviewed);
      return value == null ? [] : [{ run, value }];
    }),
  }));
  const { ticks, position } = axis(rows.flatMap(({ points }) => points.map(({ value }) => value)));

  return (
    <section className="panel wide" aria-label="Quality by metric">
      <div className="panel-heading">
        <div>
          <h2>Quality by metric</h2>
          <p>Further right is better. Hover a row for exact values.</p>
        </div>
        <ul className="button-row small">
          {runs.map((run) => (
            <li className="run-name" key={run.runId}>
              <span className="dot" style={run.style} />
              {run.shortName}
            </li>
          ))}
        </ul>
      </div>
      {rows.map(({ metric, points }) => {
        const positions = points.map(({ value }) => position(value));
        const offsets = verticalOffsets(positions);
        const start = Math.min(...positions);
        return (
          <div className="plot-row" key={metric.label}>
            <span>{metric.label}</span>
            <div
              className="plot-track"
              role="img"
              tabIndex={0}
              aria-label={`${metric.label}: ${points.map(({ run, value }) => `${run.name} ${formatPercent(value)}`).join(", ") || "unavailable"}`}
            >
              {ticks.map((tick) => (
                <span className="tick" key={tick} style={{ left: `${position(tick)}%` }} />
              ))}
              {points.length > 1 && (
                <span
                  className="span"
                  style={{ left: `${start}%`, width: `${Math.max(...positions) - start}%` }}
                />
              )}
              {points.map(({ run }, index) => (
                <span
                  className="point"
                  key={run.runId}
                  style={{
                    ...run.style,
                    left: `${positions[index]}%`,
                    top: pointCenter - 9 + offsets[index],
                  }}
                />
              ))}
              <div className="plot-tooltip">
                {points.length === 0 && "Unavailable"}
                {points.map(({ run, value }) => (
                  <span className="run-name" key={run.runId}>
                    <span className="dot" style={run.style} />
                    {run.shortName} <strong>{formatPercent(value)}</strong>
                  </span>
                ))}
              </div>
            </div>
          </div>
        );
      })}
      <div className="plot-axis" aria-hidden="true">
        <span />
        <div>
          {ticks.map((tick) => (
            <b key={tick} style={{ left: `${position(tick)}%` }}>
              {Math.round(tick * 100)}%
            </b>
          ))}
        </div>
      </div>
    </section>
  );
}
