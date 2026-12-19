import type OpenAI from "openai";
import type { Database, QueryDatabase } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import {
  selectAvailableEvaluationSources,
  selectEvaluationTestCases,
} from "../evaluation-datasets/case.queries.ts";
import { getEvaluationDatasetVersion } from "../evaluation-datasets/version.service.ts";
import { findKnowledgeBase } from "../knowledge-bases/queries.ts";
import { readExecutablePipelineConfiguration } from "../pipelines/validation.ts";
import { getPipelineVersion } from "../pipelines/version.service.ts";
import { findProject } from "../projects/queries.ts";
import { readProjectId } from "../projects/validation.ts";
import { requireSearchableIndex } from "../retrieval/service.ts";
import { createEvaluationCaseService } from "./case.service.ts";
import { insertEvaluationRun, interruptExpiredEvaluationRuns } from "./run.queries.ts";
import {
  assertEvaluationActive,
  completeEvaluationBatch,
  failEvaluationBatch,
  getEvaluationRun,
  linkEvaluationPipelineRun,
  saveEvaluationCase,
  startEvaluationCase,
} from "./run.service.ts";
import { readEvaluationBatchInput } from "./validation.ts";

const maxBatchCases = 50;
const batchAdmissionDeadlineMs = 10 * 60_000;
const batchRunDeadlineMs = batchAdmissionDeadlineMs + 3 * 60_000;
let batchRunning = false;

async function requireAvailableSources(db: QueryDatabase, projectId: string, ids: string[]) {
  if (ids.length === 0) return [];
  const available = await selectAvailableEvaluationSources(db, projectId, ids);
  if (available.length !== ids.length) {
    throw new ApiError(
      409,
      "EVALUATION_SOURCES_UNAVAILABLE",
      "Publish a dataset version with available source labels.",
    );
  }
  return available;
}

function prepareEvaluationBatch(
  db: Database,
  projectId: string,
  input: ReturnType<typeof readEvaluationBatchInput>,
  startedAt: Date,
) {
  const { datasetId, datasetVersionId, pipelineId, pipelineVersionId, concurrency, judgeModel } =
    input;
  return db.transaction(async (tx) => {
    if (!(await findProject(tx, projectId, "key share"))) {
      throw new ApiError(404, "PROJECT_NOT_FOUND", "Project not found.");
    }
    const datasetVersion = await getEvaluationDatasetVersion(
      tx,
      projectId,
      datasetId,
      datasetVersionId,
    );
    const version = await getPipelineVersion(
      tx,
      projectId,
      pipelineId,
      pipelineVersionId,
      "key share",
    );
    if (!version.indexVersionId) {
      throw new ApiError(
        409,
        "PIPELINE_VERSION_UNBOUND",
        "Publish a pipeline version with an index.",
      );
    }
    const index = await requireSearchableIndex(tx, projectId, version.indexVersionId);
    const {
      retrieval: { topK },
    } = readExecutablePipelineConfiguration(version.configuration);
    const cases = await selectEvaluationTestCases(tx, datasetVersion.id, maxBatchCases + 1);
    if (cases.length === 0 || cases.length > maxBatchCases) {
      throw new ApiError(
        400,
        "INVALID_EVALUATION_BATCH_SIZE",
        `Select a dataset version with 1 to ${maxBatchCases} cases.`,
      );
    }
    const expectedSources = [
      ...new Set(cases.flatMap(({ expectedRelevantSourceIds }) => expectedRelevantSourceIds ?? [])),
    ];
    const labeledSources = await requireAvailableSources(tx, projectId, expectedSources);
    // Serialize run creation with deletion of either indexed or labeled documents.
    const knowledgeBaseIds = [
      ...new Set([
        index.knowledgeBaseId,
        ...labeledSources.map(({ knowledgeBaseId }) => knowledgeBaseId),
      ]),
    ].sort();
    for (const id of knowledgeBaseIds) {
      if (!(await findKnowledgeBase(tx, projectId, id, "key share"))) {
        throw new ApiError(
          409,
          "EVALUATION_SOURCES_UNAVAILABLE",
          "Evaluation sources are unavailable.",
        );
      }
    }
    await requireSearchableIndex(tx, projectId, index.id);
    await requireAvailableSources(tx, projectId, expectedSources);

    const run = await insertEvaluationRun(
      tx,
      {
        projectId,
        datasetVersionId: datasetVersion.id,
        pipelineVersionId: version.id,
        indexVersionId: index.id,
        concurrency,
        judgeModel,
        topK,
        startedAt,
      },
      batchRunDeadlineMs,
      cases.map(({ id }) => id),
    );
    return { run, cases };
  });
}

export function createEvaluationBatchService(db: Database, client?: OpenAI) {
  const evaluateCase = createEvaluationCaseService(db, client);

  return async function runEvaluationBatch(
    project: string,
    body: unknown,
    onRunCreated?: (runId: string) => void,
  ) {
    const projectId = readProjectId(project);
    const input = readEvaluationBatchInput(body);
    const { pipelineId, pipelineVersionId, concurrency } = input;
    if (batchRunning) {
      throw new ApiError(409, "EVALUATION_BATCH_BUSY", "Another evaluation batch is running.");
    }
    batchRunning = true;
    const startedAt = new Date();
    const deadlineAt = performance.now() + batchAdmissionDeadlineMs;
    let runId: string | undefined;
    try {
      await db.transaction((tx) => interruptExpiredEvaluationRuns(tx, projectId));
      const { run, cases } = await prepareEvaluationBatch(db, projectId, input, startedAt);
      runId = run.id;
      onRunCreated?.(run.id);
      let nextIndex = 0;
      let stopScheduling = false;

      function canStartCase() {
        return !stopScheduling && nextIndex < cases.length && performance.now() < deadlineAt;
      }

      async function worker() {
        try {
          while (canStartCase()) {
            // Claim a distinct case before yielding to any asynchronous operation.
            const testCase = cases[nextIndex++];
            await startEvaluationCase(db, run.id, testCase.id);
            const result = await evaluateCase(
              { projectId, pipelineId, versionId: pipelineVersionId },
              testCase,
              run.topK,
              run.judgeModel,
              {
                onPipelineRunCreated: (pipelineRunId) =>
                  linkEvaluationPipelineRun(db, run.id, testCase.id, pipelineRunId),
                assertActive: () => assertEvaluationActive(db, run.id),
              },
            );
            await saveEvaluationCase(db, run.id, result);
          }
        } catch (error) {
          stopScheduling = true;
          throw error;
        }
      }

      const workers = Array.from({ length: Math.min(concurrency, cases.length) }, () => worker());
      const settled = await Promise.allSettled(workers);
      for (const result of settled) {
        if (result.status === "rejected") throw result.reason;
      }
      await completeEvaluationBatch(db, run.id);
      return await getEvaluationRun(db, projectId, run.id);
    } catch (error) {
      if (runId) await failEvaluationBatch(db, runId, error);
      throw error;
    } finally {
      batchRunning = false;
    }
  };
}
