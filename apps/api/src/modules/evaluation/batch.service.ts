import type OpenAI from "openai";
import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import {
  selectAvailableEvaluationSources,
  selectEvaluationTestCases,
} from "../evaluation-datasets/case.queries.ts";
import { getEvaluationDatasetVersion } from "../evaluation-datasets/version.service.ts";
import { readExecutablePipelineConfiguration } from "../pipelines/validation.ts";
import { getPipelineVersion } from "../pipelines/version.service.ts";
import { readProjectId } from "../projects/validation.ts";
import { requireSearchableIndex } from "../retrieval/service.ts";
import { summarizeAnswerAccuracy } from "./answer-accuracy.ts";
import { createEvaluationCaseService } from "./case.service.ts";
import { summarizeFaithfulness } from "./faithfulness.ts";
import { summarizeRetrievalRecallAtK } from "./retrieval-recall.ts";
import { summarizeSafetyViolations } from "./safety.ts";
import { summarizeBatchTelemetry } from "./telemetry.ts";
import { readEvaluationBatchInput } from "./validation.ts";

const maxBatchCases = 50;
const batchAdmissionDeadlineMs = 10 * 60_000;
let batchRunning = false;

type EvaluatedCase = Awaited<ReturnType<ReturnType<typeof createEvaluationCaseService>>>;

function notRunCase(testCase: { id: string; caseId: string }) {
  return {
    testCaseId: testCase.id,
    caseId: testCase.caseId,
    pipelineRunId: null,
    status: "not_run" as const,
    failureCode: "EVALUATION_BATCH_TIMEOUT",
    generation: null,
    metrics: null,
    telemetry: null,
  };
}

type CaseResult = EvaluatedCase | ReturnType<typeof notRunCase>;

function summarizeBatch(results: readonly CaseResult[], topK: number) {
  const failedCases = results.filter(({ status }) => status === "execution_failed").length;
  const notRunCases = results.filter(({ status }) => status === "not_run").length;
  return {
    totalCases: results.length,
    completedCases: results.length - failedCases - notRunCases,
    failedCases,
    notRunCases,
    accuracy: summarizeAnswerAccuracy(
      results.map((result) =>
        result.status === "completed" ? result.metrics.accuracy : { status: result.status },
      ),
    ),
    recall: summarizeRetrievalRecallAtK(
      topK,
      results.map((result) =>
        result.status === "completed" ? result.metrics.recall : { status: result.status },
      ),
    ),
    faithfulness: summarizeFaithfulness(
      results.map((result) =>
        result.status === "completed" ? result.metrics.faithfulness : { status: result.status },
      ),
    ),
    safety: summarizeSafetyViolations(
      results.map((result) =>
        result.status === "completed" ? result.metrics.safety : { status: result.status },
      ),
    ),
    telemetry: summarizeBatchTelemetry(
      results.flatMap(({ telemetry }) => (telemetry === null ? [] : [telemetry])),
    ),
  };
}

export function createEvaluationBatchService(db: Database, client?: OpenAI) {
  const evaluateCase = createEvaluationCaseService(db, client);

  return async function runEvaluationBatch(project: string, body: unknown) {
    const projectId = readProjectId(project);
    const input = readEvaluationBatchInput(body);
    const { datasetId, datasetVersionId, pipelineId, pipelineVersionId, concurrency } = input;
    if (batchRunning) {
      throw new ApiError(409, "EVALUATION_BATCH_BUSY", "Another evaluation batch is running.");
    }
    batchRunning = true;
    const startedAt = performance.now();
    const deadlineAt = startedAt + batchAdmissionDeadlineMs;
    try {
      const datasetVersion = await getEvaluationDatasetVersion(
        db,
        projectId,
        datasetId,
        datasetVersionId,
      );
      const version = await getPipelineVersion(db, projectId, pipelineId, pipelineVersionId);
      if (!version.indexVersionId) {
        throw new ApiError(
          409,
          "PIPELINE_VERSION_UNBOUND",
          "Publish a pipeline version with an index.",
        );
      }
      const indexVersionId = version.indexVersionId;
      const {
        retrieval: { topK },
      } = readExecutablePipelineConfiguration(version.configuration);
      const cases = await selectEvaluationTestCases(db, datasetVersion.id, maxBatchCases + 1);
      if (cases.length === 0 || cases.length > maxBatchCases) {
        throw new ApiError(
          400,
          "INVALID_EVALUATION_BATCH_SIZE",
          `Select a dataset version with 1 to ${maxBatchCases} cases.`,
        );
      }
      const expectedSources = [
        ...new Set(
          cases.flatMap(({ expectedRelevantSourceIds }) => expectedRelevantSourceIds ?? []),
        ),
      ];
      async function requireAvailableInputs() {
        await getEvaluationDatasetVersion(db, projectId, datasetId, datasetVersionId);
        await getPipelineVersion(db, projectId, pipelineId, pipelineVersionId);
        await requireSearchableIndex(db, projectId, indexVersionId);
        if (expectedSources.length > 0) {
          const available = await selectAvailableEvaluationSources(db, projectId, expectedSources);
          if (available.length !== expectedSources.length) {
            throw new ApiError(
              409,
              "EVALUATION_SOURCES_UNAVAILABLE",
              "Publish a dataset version with available source labels.",
            );
          }
        }
      }

      await requireAvailableInputs();
      const results: EvaluatedCase[] = [];
      let nextIndex = 0;
      let stopScheduling = false;

      function canStartCase() {
        return !stopScheduling && nextIndex < cases.length && performance.now() < deadlineAt;
      }

      async function worker() {
        try {
          while (canStartCase()) {
            await requireAvailableInputs();
            if (!canStartCase()) return;
            // The shared counter is advanced synchronously before the evaluation awaits.
            const index = nextIndex++;
            results[index] = await evaluateCase(
              { projectId, pipelineId, versionId: pipelineVersionId },
              cases[index],
              topK,
            );
          }
        } catch (error) {
          stopScheduling = true;
          throw error;
        }
      }

      const workers = Array.from({ length: Math.min(concurrency, cases.length) }, () => worker());
      // Keep the admission slot until every active worker has settled, even if one fails.
      const settled = await Promise.allSettled(workers);
      for (const result of settled) {
        if (result.status === "rejected") throw result.reason;
      }
      // A source or parent resource may have been deleted during provider calls.
      await requireAvailableInputs();
      const orderedResults = cases.map((testCase, index) => results[index] ?? notRunCase(testCase));
      return {
        ...input,
        indexVersionId,
        durationMs: Math.round(performance.now() - startedAt),
        cases: orderedResults,
        summary: summarizeBatch(orderedResults, topK),
      };
    } finally {
      batchRunning = false;
    }
  };
}
