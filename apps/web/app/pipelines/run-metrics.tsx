export type GenerationMetrics = {
  inputTokens?: number;
  outputTokens?: number;
  latencyMs?: number;
  estimatedCost?: { amount: number; currency: string };
};

const numberFormat = new Intl.NumberFormat("en");

function durationLabel(milliseconds: number | null | undefined) {
  return milliseconds == null ? "Unavailable" : `${numberFormat.format(milliseconds)} ms`;
}

function countLabel(tokens: number | undefined) {
  return tokens === undefined ? "Unavailable" : numberFormat.format(tokens);
}

export function RunMetrics({
  durationMs,
  generationStatus,
  telemetry,
}: {
  durationMs: number | null;
  generationStatus: string;
  telemetry?: GenerationMetrics;
}) {
  const cost = telemetry?.estimatedCost;
  return (
    <section className="retrieval-card pipeline-card" aria-labelledby="run-metrics-heading">
      <h4 id="run-metrics-heading" className="run-metrics-heading">
        Run metrics
      </h4>
      <dl className="pipeline-settings">
        <div>
          <dt>Run duration</dt>
          <dd>{durationLabel(durationMs)}</dd>
        </div>
        {generationStatus !== "skipped" && (
          <>
            <div>
              <dt>Generation latency</dt>
              <dd>{durationLabel(telemetry?.latencyMs)}</dd>
            </div>
            <div>
              <dt>Generation input tokens</dt>
              <dd>{countLabel(telemetry?.inputTokens)}</dd>
            </div>
            <div>
              <dt>Generation output tokens</dt>
              <dd>{countLabel(telemetry?.outputTokens)}</dd>
            </div>
            <div>
              <dt>Estimated generation cost</dt>
              <dd>
                {cost
                  ? new Intl.NumberFormat("en", {
                      style: "currency",
                      currency: cost.currency,
                      currencyDisplay: "code",
                      maximumFractionDigits: 8,
                    }).format(cost.amount)
                  : "Unavailable"}
              </dd>
            </div>
          </>
        )}
      </dl>
      {generationStatus === "skipped" && (
        <p className="muted">Generation was skipped for this run.</p>
      )}
    </section>
  );
}
