import { json, Router } from "express";
import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { getEvaluationTestCase, listEvaluationTestCases } from "./case.service.ts";
import {
  createEvaluationDataset,
  deleteEvaluationDataset,
  getEvaluationDataset,
  listEvaluationDatasets,
  renameEvaluationDataset,
} from "./service.ts";
import {
  getEvaluationDatasetVersion,
  importEvaluationDatasetVersion,
  listEvaluationDatasetVersions,
  publishEvaluationDatasetVersion,
} from "./version.service.ts";

type ProjectParams = { projectId: string };
type DatasetParams = ProjectParams & { datasetId: string };
type VersionParams = DatasetParams & { versionId: string };
type CaseParams = VersionParams & { caseId: string };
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

  router.get<DatasetParams>("/:datasetId/versions", async (request, response) => {
    const { projectId, datasetId } = request.params;
    response.json(await listEvaluationDatasetVersions(db, projectId, datasetId));
  });

  router.post<DatasetParams>("/:datasetId/versions", parseJson, async (request, response) => {
    if (request.is("application/json") === false && Number(request.get("Content-Length")) !== 0) {
      throw new ApiError(
        415,
        "INVALID_EVALUATION_DATASET_VERSION_CONTENT_TYPE",
        "Send application/json.",
      );
    }
    const { projectId, datasetId } = request.params;
    const version = await publishEvaluationDatasetVersion(db, projectId, datasetId, request.body);
    response.status(201).json(version);
  });

  router.post<DatasetParams>(
    "/:datasetId/versions/import",
    parseJson,
    async (request, response) => {
      if (!request.is("application/json")) {
        throw new ApiError(415, "INVALID_EVALUATION_IMPORT_CONTENT_TYPE", "Send application/json.");
      }
      const { projectId, datasetId } = request.params;
      const imported = await importEvaluationDatasetVersion(
        db,
        projectId,
        datasetId,
        request.query.knowledgeBaseId,
        request.body,
      );
      response.status(201).json(imported);
    },
  );

  router.get<VersionParams>("/:datasetId/versions/:versionId", async (request, response) => {
    const { projectId, datasetId, versionId } = request.params;
    response.json(await getEvaluationDatasetVersion(db, projectId, datasetId, versionId));
  });

  router.get<VersionParams>("/:datasetId/versions/:versionId/cases", async (request, response) => {
    const { projectId, datasetId, versionId } = request.params;
    response.json(await listEvaluationTestCases(db, projectId, datasetId, versionId));
  });

  router.get<CaseParams>(
    "/:datasetId/versions/:versionId/cases/:caseId",
    async (request, response) => {
      const { projectId, datasetId, versionId, caseId } = request.params;
      response.json(await getEvaluationTestCase(db, projectId, datasetId, versionId, caseId));
    },
  );

  return router;
}
