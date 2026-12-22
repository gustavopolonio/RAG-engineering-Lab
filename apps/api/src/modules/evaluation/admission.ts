import { ApiError } from "../../http/errors.ts";

const batchAdmissionDeadlineMs = 10 * 60_000;
const batchRunDeadlineMs = batchAdmissionDeadlineMs + 3 * 60_000;
let batchRunning = false;

export type EvaluationAdmission = {
  startedAt: Date;
  caseDeadlineAt: number;
  runDeadlineAt: Date;
};

export async function withEvaluationAdmission<T>(
  execute: (admission: EvaluationAdmission) => Promise<T>,
): Promise<T> {
  if (batchRunning) {
    throw new ApiError(409, "EVALUATION_BATCH_BUSY", "Another evaluation batch is running.");
  }
  batchRunning = true;
  const startedAt = new Date();
  try {
    return await execute({
      startedAt,
      caseDeadlineAt: performance.now() + batchAdmissionDeadlineMs,
      runDeadlineAt: new Date(startedAt.getTime() + batchRunDeadlineMs),
    });
  } finally {
    batchRunning = false;
  }
}
