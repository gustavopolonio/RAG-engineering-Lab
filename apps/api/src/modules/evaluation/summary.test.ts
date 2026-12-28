import { describe, expect, it } from "vitest";
import { summarizePipelineLatency } from "./summary.ts";
import { summarizeEvaluationTelemetry } from "./telemetry.ts";

function telemetry(latencyMs: number | null) {
  return summarizeEvaluationTelemetry(
    { latencyMs, calls: { queryEmbedding: [], generation: [] } },
    { accuracy: [], faithfulness: [], safety: [] },
  );
}

describe("pipeline latency", () => {
  it("uses only measured completed cases for the average and percentiles", () => {
    expect(
      summarizePipelineLatency([
        { status: "completed", telemetry: telemetry(100) },
        { status: "completed", telemetry: telemetry(300) },
        { status: "completed", telemetry: telemetry(0) },
        { status: "completed", telemetry: telemetry(null) },
        { status: "completed", telemetry: telemetry(-1) },
        { status: "completed", telemetry: telemetry(Infinity) },
        { status: "completed", telemetry: telemetry(NaN) },
        { status: "execution_failed", telemetry: telemetry(900) },
        { status: "not_run", telemetry: null },
      ]),
    ).toEqual({ averageMs: 400 / 3, p50Ms: 100, p95Ms: 280, measuredCases: 3, coverage: 1 / 3 });
  });

  it("interpolates between sorted measurements for an even sample", () => {
    const results = [10000, 3000, 1000, 5000, 6000, 2000].map((ms) => ({
      status: "completed" as const,
      telemetry: telemetry(ms),
    }));
    expect(summarizePipelineLatency(results)).toMatchObject({ p50Ms: 4000, p95Ms: 9000 });
  });

  it("uses the exact rank for 21 cases and preserves a single zero measurement", () => {
    const results = Array.from({ length: 21 }, (_, i) => ({
      status: "completed" as const,
      telemetry: telemetry(i === 20 ? 12000 : (i + 1) * 100),
    }));
    expect(summarizePipelineLatency(results)).toMatchObject({ p50Ms: 1100, p95Ms: 2000 });
    expect(summarizePipelineLatency([{ status: "completed", telemetry: telemetry(0) }])).toEqual({
      averageMs: 0,
      p50Ms: 0,
      p95Ms: 0,
      measuredCases: 1,
      coverage: 1,
    });
  });

  it("returns unavailable latency when no completed case has a measurement", () => {
    expect(summarizePipelineLatency([{ status: "execution_failed", telemetry: null }])).toEqual({
      averageMs: null,
      p50Ms: null,
      p95Ms: null,
      measuredCases: 0,
      coverage: 0,
    });
    expect(summarizePipelineLatency([])).toEqual({
      averageMs: null,
      p50Ms: null,
      p95Ms: null,
      measuredCases: 0,
      coverage: null,
    });
  });
});
