import type { scoreAnswerAccuracy } from "./answer-accuracy.ts";
import type { scoreFaithfulness } from "./faithfulness.ts";
import type { scoreRetrievalPrecisionAtK } from "./retrieval-precision.ts";
import type { scoreRetrievalRecallAtK } from "./retrieval-recall.ts";
import type { scoreSafetyViolation } from "./safety.ts";
import type { summarizeEvaluationTelemetry } from "./telemetry.ts";

export type EvaluationMetrics = {
  accuracy: Awaited<ReturnType<typeof scoreAnswerAccuracy>>;
  recall: ReturnType<typeof scoreRetrievalRecallAtK>;
  precision: ReturnType<typeof scoreRetrievalPrecisionAtK>;
  faithfulness: Awaited<ReturnType<typeof scoreFaithfulness>>;
  safety: Awaited<ReturnType<typeof scoreSafetyViolation>>;
};

// Older saved JSON payloads include recall evidence but may predate precision scoring.
export type StoredEvaluationMetrics = Omit<EvaluationMetrics, "precision"> & {
  precision?: EvaluationMetrics["precision"];
};

export type EvaluationTelemetry = ReturnType<typeof summarizeEvaluationTelemetry>;
