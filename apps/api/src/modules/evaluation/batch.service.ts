import type OpenAI from "openai";
import type { Database, QueryDatabase } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { getEvaluationDatasetVersion } from "../evaluation-datasets/version.service.ts";
import { findKnowledgeBase } from "../knowledge-bases/queries.ts";
import { readExecutablePipelineConfiguration } from "../pipelines/validation.ts";
import { getPipelineVersion } from "../pipelines/version.service.ts";
import { findProject } from "../projects/queries.ts";
import { readProjectId } from "../projects/validation.ts";
import { requireSearchableIndex } from "../retrieval/service.ts";
import { withEvaluationAdmission, type EvaluationAdmission } from "./admission.ts";
import { createEvaluationCaseService } from "./case.service.ts";
import { prepareEvaluationCases, requireAvailableSources } from "./dataset.service.ts";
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

export async function prepareEvaluationBatch(
  tx: QueryDatabase,
  projectId: string,
  input: ReturnType<typeof readEvaluationBatchInput>,
  admission: EvaluationAdmission,
  association?: { experimentId: string; experimentExecutionId: string },
) {
  const { datasetId, datasetVersionId, pipelineId, pipelineVersionId, concurrency, judgeModel } =
    input;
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
  const { cases, expectedSources, labeledSources } = await prepareEvaluationCases(
    tx,
    projectId,
    datasetVersion.id,
  );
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
      ...association,
      datasetVersionId: datasetVersion.id,
      pipelineVersionId: version.id,
      indexVersionId: index.id,
      concurrency,
      judgeModel,
      topK,
      startedAt: admission.startedAt,
      deadlineAt: admission.runDeadlineAt,
    },
    cases.map(({ id }) => id),
  );
  return { run, cases, pipelineId };
}

export type PreparedEvaluationBatch = Awaited<ReturnType<typeof prepareEvaluationBatch>>;

export function createEvaluationBatchRunner(db: Database, client?: OpenAI) {
  const evaluateCase = createEvaluationCaseService(db, client);

  return async function executeEvaluationBatch(
    { run, cases, pipelineId }: PreparedEvaluationBatch,
    caseDeadlineAt: number,
    onRunCreated?: (runId: string) => void,
  ) {
    const { projectId, pipelineVersionId, concurrency } = run;
    try {
      onRunCreated?.(run.id);
      let nextIndex = 0;
      let stopScheduling = false;

      function canStartCase() {
        return !stopScheduling && nextIndex < cases.length && performance.now() < caseDeadlineAt;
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
    } catch (error) {
      await failEvaluationBatch(db, run.id, error);
      throw error;
    }
  };
}

export function createEvaluationBatchService(db: Database, client?: OpenAI) {
  const executeBatch = createEvaluationBatchRunner(db, client);

  return function runEvaluationBatch(
    project: string,
    body: unknown,
    onRunCreated?: (runId: string) => void,
  ) {
    const projectId = readProjectId(project);
    const input = readEvaluationBatchInput(body);
    return withEvaluationAdmission(async (admission) => {
      await db.transaction((tx) => interruptExpiredEvaluationRuns(tx, projectId));
      const batch = await db.transaction(async (tx) => {
        if (!(await findProject(tx, projectId, "key share"))) {
          throw new ApiError(404, "PROJECT_NOT_FOUND", "Project not found.");
        }
        return prepareEvaluationBatch(tx, projectId, input, admission);
      });
      await executeBatch(batch, admission.caseDeadlineAt, onRunCreated);
      return getEvaluationRun(db, projectId, batch.run.id);
    });
  };
}
