import type { EvaluationRun } from "../evaluation/types";
import type { Tone } from "../ui/feedback";
import { formatDate, plural } from "../ui/format";

export type Execution = { id: string; runs: EvaluationRun[] };

export function groupExecutions(runs: EvaluationRun[]): Execution[] {
  const groups = Map.groupBy(
    runs.filter(({ experimentExecutionId }) => experimentExecutionId !== null),
    ({ experimentExecutionId }) => experimentExecutionId as string,
  );
  return [...groups].map(([id, runs]) => ({ id, runs }));
}

export function executionStatus(runs: EvaluationRun[]): { label: string; tone: Tone } {
  if (runs.some(({ status }) => status === "running")) return { label: "Running", tone: "blue" };
  if (runs.some(({ redactedAt }) => redactedAt))
    return { label: "Evidence unavailable", tone: "red" };
  if (runs.some(({ status }) => status === "failed")) return { label: "Incomplete", tone: "amber" };
  return { label: "Completed", tone: "green" };
}

export function executionLabel({ runs }: Execution) {
  return `${formatDate(runs[0].startedAt)}, ${plural(runs.length, "run")}, ${executionStatus(runs).label}`;
}
