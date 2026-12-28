import { json, Router } from "express";
import type OpenAI from "openai";
import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { listExperimentCaseResults } from "./case.service.ts";
import { compareExperimentExecution } from "./comparison.service.ts";
import { getExperimentDatasetVersion, selectExperimentDatasetVersion } from "./dataset.service.ts";
import { exportExperimentExecution } from "./export.service.ts";
import { getExperimentExecutionMetrics } from "./metrics.service.ts";
import {
  listExperimentPipelineVersions,
  replaceExperimentPipelineVersions,
} from "./pipeline.service.ts";
import { createExperimentExecutionService, listExperimentEvaluationRuns } from "./run.service.ts";
import {
  createExperiment,
  deleteExperiment,
  getExperiment,
  listExperiments,
  updateExperiment,
} from "./service.ts";

type ProjectParams = { projectId: string };
type ExperimentParams = ProjectParams & { experimentId: string };
type ExecutionParams = ExperimentParams & { executionId: string };
const parseJson = json();

export function createExperimentsRouter(db: Database, client?: OpenAI) {
  const router = Router({ mergeParams: true });
  const executeExperiment = createExperimentExecutionService(db, client);

  router.get<ProjectParams>("/", async (request, response) => {
    response.json(await listExperiments(db, request.params.projectId));
  });

  router.post<ProjectParams>("/", parseJson, async (request, response) => {
    const experiment = await createExperiment(db, request.params.projectId, request.body);
    response.status(201).json(experiment);
  });

  router.get<ExperimentParams>("/:experimentId", async (request, response) => {
    const { projectId, experimentId } = request.params;
    response.json(await getExperiment(db, projectId, experimentId));
  });

  router.patch<ExperimentParams>("/:experimentId", parseJson, async (request, response) => {
    const { projectId, experimentId } = request.params;
    response.json(await updateExperiment(db, projectId, experimentId, request.body));
  });

  router.delete<ExperimentParams>("/:experimentId", async (request, response) => {
    const { projectId, experimentId } = request.params;
    await deleteExperiment(db, projectId, experimentId);
    response.status(204).end();
  });

  router.get<ExperimentParams>("/:experimentId/pipeline-versions", async (request, response) => {
    const { projectId, experimentId } = request.params;
    response.json(await listExperimentPipelineVersions(db, projectId, experimentId));
  });

  router.put<ExperimentParams>(
    "/:experimentId/pipeline-versions",
    parseJson,
    async (request, response) => {
      const { projectId, experimentId } = request.params;
      response.json(
        await replaceExperimentPipelineVersions(db, projectId, experimentId, request.body),
      );
    },
  );

  router.get<ExperimentParams>("/:experimentId/dataset-version", async (request, response) => {
    const { projectId, experimentId } = request.params;
    response.json(await getExperimentDatasetVersion(db, projectId, experimentId));
  });

  router.put<ExperimentParams>(
    "/:experimentId/dataset-version",
    parseJson,
    async (request, response) => {
      const { projectId, experimentId } = request.params;
      response.json(
        await selectExperimentDatasetVersion(db, projectId, experimentId, request.body),
      );
    },
  );

  router.get<ExperimentParams>("/:experimentId/runs", async (request, response) => {
    response.set("Cache-Control", "no-store");
    const { projectId, experimentId } = request.params;
    response.json(await listExperimentEvaluationRuns(db, projectId, experimentId));
  });

  router.post<ExperimentParams>("/:experimentId/runs", parseJson, async (request, response) => {
    response.set("Cache-Control", "no-store");
    if (!request.is("application/json")) {
      throw new ApiError(
        415,
        "INVALID_EXPERIMENT_EXECUTION_CONTENT_TYPE",
        "Send application/json.",
      );
    }
    const { projectId, experimentId } = request.params;
    response.json(
      await executeExperiment(projectId, experimentId, request.body, (executionId) => {
        response.set("Experiment-Execution-Id", executionId);
      }),
    );
  });

  router.get<ExecutionParams>(
    "/:experimentId/executions/:executionId/metrics",
    async (request, response) => {
      response.set("Cache-Control", "no-store");
      const { projectId, experimentId, executionId } = request.params;
      response.json(await getExperimentExecutionMetrics(db, projectId, experimentId, executionId));
    },
  );

  router.get<ExecutionParams>(
    "/:experimentId/executions/:executionId/comparison",
    async (request, response) => {
      response.set("Cache-Control", "no-store");
      const { projectId, experimentId, executionId } = request.params;
      response.json(
        await compareExperimentExecution(
          db,
          projectId,
          experimentId,
          executionId,
          request.query.baselineRunId,
        ),
      );
    },
  );

  router.get<ExecutionParams>(
    "/:experimentId/executions/:executionId/cases",
    async (request, response) => {
      response.set("Cache-Control", "no-store");
      const { projectId, experimentId, executionId } = request.params;
      response.json(await listExperimentCaseResults(db, projectId, experimentId, executionId));
    },
  );

  router.get<ExecutionParams>(
    "/:experimentId/executions/:executionId/export",
    async (request, response) => {
      response.set("Cache-Control", "no-store");
      const { projectId, experimentId, executionId } = request.params;
      const file = await exportExperimentExecution(
        db,
        projectId,
        experimentId,
        executionId,
        request.query,
      );
      response.attachment(file.filename).type(file.contentType).send(file.content);
    },
  );

  return router;
}
