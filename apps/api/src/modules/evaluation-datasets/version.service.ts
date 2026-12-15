import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { findProject } from "../projects/queries.ts";
import { readProjectId } from "../projects/validation.ts";
import { requireEvaluationDataset } from "./service.ts";
import {
  readEvaluationDatasetId,
  readEvaluationDatasetVersionId,
  validateEvaluationDatasetVersionPublication,
} from "./validation.ts";
import {
  findEvaluationDatasetVersion,
  insertNextEvaluationDatasetVersion,
  selectEvaluationDatasetVersions,
} from "./version.queries.ts";

export async function listEvaluationDatasetVersions(
  db: Database,
  project: string,
  dataset: string,
) {
  const datasetId = readEvaluationDatasetId(dataset);
  await requireEvaluationDataset(db, readProjectId(project), datasetId);
  return selectEvaluationDatasetVersions(db, datasetId);
}

export async function getEvaluationDatasetVersion(
  db: Database,
  project: string,
  dataset: string,
  version: string,
) {
  const projectId = readProjectId(project);
  const datasetId = readEvaluationDatasetId(dataset);
  const versionId = readEvaluationDatasetVersionId(version);
  await requireEvaluationDataset(db, projectId, datasetId);
  const found = await findEvaluationDatasetVersion(db, datasetId, versionId);
  if (!found) {
    throw new ApiError(404, "EVALUATION_DATASET_VERSION_NOT_FOUND", "Dataset version not found.");
  }
  return found;
}

export function publishEvaluationDatasetVersion(
  db: Database,
  project: string,
  dataset: string,
  body: unknown,
) {
  const projectId = readProjectId(project);
  const datasetId = readEvaluationDatasetId(dataset);
  validateEvaluationDatasetVersionPublication(body);
  return db.transaction(async (tx) => {
    // Match project deletion's lock order before serializing publications on the dataset.
    await findProject(tx, projectId, "key share");
    await requireEvaluationDataset(tx, projectId, datasetId, "update");
    return insertNextEvaluationDatasetVersion(tx, datasetId);
  });
}
