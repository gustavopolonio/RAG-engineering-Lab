import { describe, expect, it } from "vitest";
import { summarizePipelineLatency } from "./summary.ts";
import { summarizeEvaluationTelemetry } from "./telemetry.ts";

function telemetry(latencyMs: number | null) {
  return summarizeEvaluationTelemetry(
    { latencyMs, calls: { queryEmbedding: [], generation: [] } },
    { accuracy: [], faithfulness: [], safety: [] },
  );
}

describe("average pipeline latency", () => {
  it("averages measured successful executions and reports measurement coverage", () => {
    expect(
      summarizePipelineLatency([
        { status: "completed", telemetry: telemetry(100) },
        { status: "completed", telemetry: telemetry(300) },
        { status: "completed", telemetry: telemetry(0) },
        { status: "completed", telemetry: telemetry(null) },
        { status: "execution_failed", telemetry: telemetry(900) },
        { status: "not_run", telemetry: null },
      ]),
    ).toEqual({ averageMs: 400 / 3, measuredCases: 3, coverage: 0.5 });
  });

  it("returns unavailable latency when no completed case has a measurement", () => {
    expect(summarizePipelineLatency([{ status: "execution_failed", telemetry: null }])).toEqual({
      averageMs: null,
      measuredCases: 0,
      coverage: 0,
    });
    expect(summarizePipelineLatency([])).toEqual({
      averageMs: null,
      measuredCases: 0,
      coverage: null,
    });
  });
});
