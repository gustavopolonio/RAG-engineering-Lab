import { json, Router } from "express";
import type { Database } from "../../db/client.ts";
import { getExperimentDatasetVersion, selectExperimentDatasetVersion } from "./dataset.service.ts";
import {
  listExperimentPipelineVersions,
  replaceExperimentPipelineVersions,
} from "./pipeline.service.ts";
import {
  createExperiment,
  deleteExperiment,
  getExperiment,
  listExperiments,
  updateExperiment,
} from "./service.ts";

type ProjectParams = { projectId: string };
type ExperimentParams = ProjectParams & { experimentId: string };
const parseJson = json();

export function createExperimentsRouter(db: Database) {
  const router = Router({ mergeParams: true });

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

  return router;
}
