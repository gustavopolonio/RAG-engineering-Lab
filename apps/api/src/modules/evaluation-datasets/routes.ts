import { json, Router } from "express";
import type { Database } from "../../db/client.ts";
import {
  createEvaluationDataset,
  deleteEvaluationDataset,
  getEvaluationDataset,
  listEvaluationDatasets,
  renameEvaluationDataset,
} from "./service.ts";

type ProjectParams = { projectId: string };
type DatasetParams = ProjectParams & { datasetId: string };
const parseJson = json();

export function createEvaluationDatasetsRouter(db: Database) {
  const router = Router({ mergeParams: true });

  router.get<ProjectParams>("/", async (request, response) => {
    response.json(await listEvaluationDatasets(db, request.params.projectId));
  });

  router.post<ProjectParams>("/", parseJson, async (request, response) => {
    const dataset = await createEvaluationDataset(db, request.params.projectId, request.body);
    response.status(201).json(dataset);
  });

  router.get<DatasetParams>("/:datasetId", async (request, response) => {
    const { projectId, datasetId } = request.params;
    response.json(await getEvaluationDataset(db, projectId, datasetId));
  });

  router.patch<DatasetParams>("/:datasetId", parseJson, async (request, response) => {
    const { projectId, datasetId } = request.params;
    response.json(await renameEvaluationDataset(db, projectId, datasetId, request.body));
  });

  router.delete<DatasetParams>("/:datasetId", async (request, response) => {
    const { projectId, datasetId } = request.params;
    await deleteEvaluationDataset(db, projectId, datasetId);
    response.status(204).end();
  });

  return router;
}
