import { randomUUID } from "node:crypto";
import type OpenAI from "openai";
import type { Database, QueryDatabase } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { withEvaluationAdmission, type EvaluationAdmission } from "../evaluation/admission.ts";
import {
  createEvaluationBatchRunner,
  prepareEvaluationBatch,
  type PreparedEvaluationBatch,
} from "../evaluation/batch.service.ts";
import { interruptExpiredEvaluationRuns, selectEvaluationRuns } from "../evaluation/run.queries.ts";
import { describeRun, failEvaluationBatch } from "../evaluation/run.service.ts";
import { findProject } from "../projects/queries.ts";
import { readProjectId } from "../projects/validation.ts";
import { requireProjectDatasetVersion } from "./dataset.service.ts";
import { selectExperimentPipelineVersions } from "./pipeline.queries.ts";
import { lockExperimentDatasetVersion } from "./queries.ts";
import { requireExperiment } from "./service.ts";
import { readExperimentExecutionInput, readExperimentId } from "./validation.ts";

function prepareExperimentExecution(
  db: Database,
  projectId: string,
  experimentId: string,
  experimentExecutionId: string,
  input: ReturnType<typeof readExperimentExecutionInput>,
  admission: EvaluationAdmission,
) {
  return db.transaction(async (tx) => {
    await findProject(tx, projectId, "key share");
    const experiment = await requireExperiment(tx, projectId, experimentId, "no key update");
    if (!experiment.datasetVersionId) {
      throw new ApiError(409, "EXPERIMENT_DATASET_REQUIRED", "Select a dataset version first.");
    }
    const dataset = await requireProjectDatasetVersion(
      tx,
      projectId,
      experiment.datasetVersionId,
      "key share",
    );
    const versions = await selectExperimentPipelineVersions(tx, projectId, experimentId);
    if (versions.length === 0) {
      throw new ApiError(
        409,
        "EXPERIMENT_PIPELINES_REQUIRED",
        "Select at least one pipeline version.",
      );
    }

    // Admit the entire selection atomically before making any provider calls.
    const batches: PreparedEvaluationBatch[] = [];
    for (const version of versions) {
      batches.push(
        await prepareEvaluationBatch(
          tx,
          projectId,
          {
            ...input,
            datasetId: dataset.datasetId,
            datasetVersionId: dataset.datasetVersionId,
            pipelineId: version.pipelineId,
            pipelineVersionId: version.pipelineVersionId,
          },
          admission,
          { experimentId, experimentExecutionId },
        ),
      );
      if (performance.now() >= admission.caseDeadlineAt) {
        throw new ApiError(
          409,
          "EVALUATION_BATCH_TIMEOUT",
          "The experiment admission deadline was reached.",
        );
      }
    }
    await lockExperimentDatasetVersion(tx, projectId, experimentId);
    return { datasetVersionId: dataset.datasetVersionId, batches };
  });
}

function readExperimentRuns(
  db: Database,
  projectId: string,
  experimentId: string,
  experimentExecutionId?: string,
) {
  return db.transaction(async (tx) => {
    await requireExperiment(tx, projectId, experimentId);
    await interruptExpiredEvaluationRuns(tx, projectId);
    return (await selectEvaluationRuns(tx, projectId, { experimentId, experimentExecutionId })).map(
      describeRun,
    );
  });
}

export async function requireExperimentExecutionRuns(
  tx: QueryDatabase,
  projectId: string,
  experimentId: string,
  experimentExecutionId: string,
) {
  const experiment = await requireExperiment(tx, projectId, experimentId);
  await interruptExpiredEvaluationRuns(tx, projectId);
  // Serialize reads of case results with run completion and source redaction.
  const runs = await selectEvaluationRuns(
    tx,
    projectId,
    { experimentId, experimentExecutionId },
    "share",
  );
  if (!runs.length) {
    throw new ApiError(404, "EXPERIMENT_EXECUTION_NOT_FOUND", "Experiment execution not found.");
  }
  return {
    experimentId: experiment.id,
    experimentExecutionId,
    datasetVersionId: runs[0].datasetVersionId,
    runs,
  };
}

export function listExperimentEvaluationRuns(db: Database, project: string, id: string) {
  return readExperimentRuns(db, readProjectId(project), readExperimentId(id));
}

export function createExperimentExecutionService(db: Database, client?: OpenAI) {
  const executeBatch = createEvaluationBatchRunner(db, client);

  return function executeExperiment(
    project: string,
    id: string,
    body: unknown,
    onExecutionCreated?: (executionId: string) => void,
  ) {
    const projectId = readProjectId(project);
    const experimentId = readExperimentId(id);
    const input = readExperimentExecutionInput(body);
    return withEvaluationAdmission(async (admission) => {
      await db.transaction((tx) => interruptExpiredEvaluationRuns(tx, projectId));
      const experimentExecutionId = randomUUID();
      const { datasetVersionId, batches } = await prepareExperimentExecution(
        db,
        projectId,
        experimentId,
        experimentExecutionId,
        input,
        admission,
      );
      let nextBatch = 0;
      try {
        onExecutionCreated?.(experimentExecutionId);
        for (; nextBatch < batches.length; nextBatch++) {
          try {
            await executeBatch(batches[nextBatch], admission.caseDeadlineAt);
          } catch (error) {
            // An interrupted or redacted run has its own persisted failure state.
            if (!(error instanceof ApiError)) throw error;
          }
        }
      } catch (error) {
        for (const batch of batches.slice(nextBatch)) {
          await failEvaluationBatch(db, batch.run.id, error);
        }
        throw error;
      }
      const runs = await readExperimentRuns(db, projectId, experimentId, experimentExecutionId);
      return { experimentId, experimentExecutionId, datasetVersionId, runs };
    });
  };
}
