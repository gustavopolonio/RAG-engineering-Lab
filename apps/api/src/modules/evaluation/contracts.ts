import type { scoreAnswerAccuracy } from "./answer-accuracy.ts";
import type { scoreFaithfulness } from "./faithfulness.ts";
import type { scoreRetrievalRecallAtK } from "./retrieval-recall.ts";
import type { scoreSafetyViolation } from "./safety.ts";
import type { summarizeEvaluationTelemetry } from "./telemetry.ts";

export type EvaluationMetrics = {
  accuracy: Awaited<ReturnType<typeof scoreAnswerAccuracy>>;
  recall: ReturnType<typeof scoreRetrievalRecallAtK>;
  faithfulness: Awaited<ReturnType<typeof scoreFaithfulness>>;
  safety: Awaited<ReturnType<typeof scoreSafetyViolation>>;
};

export type EvaluationTelemetry = ReturnType<typeof summarizeEvaluationTelemetry>;
