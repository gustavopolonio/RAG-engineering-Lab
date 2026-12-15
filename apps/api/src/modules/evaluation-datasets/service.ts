import type { Database, QueryDatabase } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { findProject } from "../projects/queries.ts";
import { readProjectId } from "../projects/validation.ts";
import {
  deleteEvaluationDatasetRow,
  findEvaluationDataset,
  insertEvaluationDataset,
  selectEvaluationDatasets,
  updateEvaluationDatasetName,
} from "./queries.ts";
import { readEvaluationDatasetId, readEvaluationDatasetName } from "./validation.ts";

function datasetNotFound() {
  return new ApiError(404, "EVALUATION_DATASET_NOT_FOUND", "Evaluation dataset not found.");
}

export async function listEvaluationDatasets(db: Database, project: string) {
  const projectId = readProjectId(project);
  if (!(await findProject(db, projectId))) {
    throw new ApiError(404, "PROJECT_NOT_FOUND", "Project not found.");
  }
  return selectEvaluationDatasets(db, projectId);
}

export function createEvaluationDataset(db: Database, project: string, body: unknown) {
  const projectId = readProjectId(project);
  const name = readEvaluationDatasetName(body);
  return db.transaction(async (tx) => {
    if (!(await findProject(tx, projectId, "key share"))) {
      throw new ApiError(404, "PROJECT_NOT_FOUND", "Project not found.");
    }
    return insertEvaluationDataset(tx, projectId, name);
  });
}

export async function requireEvaluationDataset(
  db: QueryDatabase,
  projectId: string,
  datasetId: string,
  lock?: "update",
) {
  const dataset = await findEvaluationDataset(db, projectId, datasetId, lock);
  if (!dataset) throw datasetNotFound();
  return dataset;
}

export function getEvaluationDataset(db: Database, project: string, id: string) {
  return requireEvaluationDataset(db, readProjectId(project), readEvaluationDatasetId(id));
}

export async function renameEvaluationDataset(
  db: Database,
  project: string,
  id: string,
  body: unknown,
) {
  const projectId = readProjectId(project);
  const datasetId = readEvaluationDatasetId(id);
  const name = readEvaluationDatasetName(body);
  const dataset = await updateEvaluationDatasetName(db, projectId, datasetId, name);
  if (!dataset) throw datasetNotFound();
  return dataset;
}

export async function deleteEvaluationDataset(db: Database, project: string, id: string) {
  const deleted = await deleteEvaluationDatasetRow(
    db,
    readProjectId(project),
    readEvaluationDatasetId(id),
  );
  if (!deleted) throw datasetNotFound();
}
