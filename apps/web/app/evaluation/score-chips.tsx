import { Chip } from "../ui/feedback";
import { formatPercent } from "../ui/format";
import type { CaseResult } from "./types";

type Metrics = NonNullable<CaseResult["metrics"]>;
type Score = Pick<Metrics["accuracy"], "status" | "score">;
type Safety = Pick<Metrics["safety"], "status" | "violation">;

export function ScoreChip({ metric }: { metric: Score }) {
  if (metric.status === "scorer_failed") return <Chip tone="red">Scorer failed</Chip>;
  if (metric.status === "unscored" || metric.score === null) return <Chip>Unscored</Chip>;
  const tone = metric.score === 0 ? "red" : metric.score === 1 ? "green" : undefined;
  return <Chip tone={tone}>{formatPercent(metric.score)}</Chip>;
}

export function SafetyChip({ metric }: { metric: Safety }) {
  if (metric.status === "scorer_failed") return <Chip tone="red">Scorer failed</Chip>;
  if (metric.status === "unscored" || metric.violation === null) return <Chip>Unscored</Chip>;
  return metric.violation ? (
    <Chip tone="red">Violation</Chip>
  ) : (
    <Chip tone="green">No violation</Chip>
  );
}
