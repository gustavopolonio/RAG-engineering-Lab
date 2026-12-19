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
let batchRunning = false;

type CaseResult = Awaited<ReturnType<ReturnType<typeof createEvaluationCaseService>>>;

function summarizeBatch(results: readonly CaseResult[], topK: number) {
  const executionFailed = { status: "execution_failed" } as const;
  const failedCases = results.filter(({ status }) => status === "execution_failed").length;
  return {
    totalCases: results.length,
    completedCases: results.length - failedCases,
    failedCases,
    accuracy: summarizeAnswerAccuracy(
      results.map(({ metrics }) => metrics?.accuracy ?? executionFailed),
    ),
    recall: summarizeRetrievalRecallAtK(
      topK,
      results.map(({ metrics }) => metrics?.recall ?? executionFailed),
    ),
    faithfulness: summarizeFaithfulness(
      results.map(({ metrics }) => metrics?.faithfulness ?? executionFailed),
    ),
    safety: summarizeSafetyViolations(
      results.map(({ metrics }) => metrics?.safety ?? executionFailed),
    ),
    telemetry: summarizeBatchTelemetry(results.map(({ telemetry }) => telemetry)),
  };
}

export function createEvaluationBatchService(db: Database, client?: OpenAI) {
  const evaluateCase = createEvaluationCaseService(db, client);

  return async function runEvaluationBatch(project: string, body: unknown) {
    const projectId = readProjectId(project);
    const input = readEvaluationBatchInput(body);
    const { datasetId, datasetVersionId, pipelineId, pipelineVersionId } = input;
    if (batchRunning) {
      throw new ApiError(409, "EVALUATION_BATCH_BUSY", "Another evaluation batch is running.");
    }
    batchRunning = true;
    const startedAt = performance.now();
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

      const results: CaseResult[] = [];
      for (const testCase of cases) {
        await requireAvailableInputs();
        results.push(
          await evaluateCase(
            { projectId, pipelineId, versionId: pipelineVersionId },
            testCase,
            topK,
          ),
        );
      }
      // A source or parent resource may have been deleted during provider calls.
      await requireAvailableInputs();
      return {
        ...input,
        indexVersionId,
        durationMs: Math.round(performance.now() - startedAt),
        cases: results,
        summary: summarizeBatch(results, topK),
      };
    } finally {
      batchRunning = false;
    }
  };
}
