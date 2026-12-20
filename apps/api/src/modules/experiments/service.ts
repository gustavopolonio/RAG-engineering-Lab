import type { Database, QueryDatabase } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { findProject } from "../projects/queries.ts";
import { readProjectId } from "../projects/validation.ts";
import {
  deleteExperimentRow,
  findExperiment,
  insertExperiment,
  selectExperiments,
  updateExperimentRow,
} from "./queries.ts";
import { readExperimentId, readExperimentInput, readExperimentUpdate } from "./validation.ts";

function experimentNotFound() {
  return new ApiError(404, "EXPERIMENT_NOT_FOUND", "Experiment not found.");
}

export async function listExperiments(db: Database, project: string) {
  const projectId = readProjectId(project);
  if (!(await findProject(db, projectId))) {
    throw new ApiError(404, "PROJECT_NOT_FOUND", "Project not found.");
  }
  return selectExperiments(db, projectId);
}

export function createExperiment(db: Database, project: string, body: unknown) {
  const projectId = readProjectId(project);
  const input = readExperimentInput(body);
  return db.transaction(async (tx) => {
    if (!(await findProject(tx, projectId, "key share"))) {
      throw new ApiError(404, "PROJECT_NOT_FOUND", "Project not found.");
    }
    return insertExperiment(tx, projectId, input);
  });
}

export async function requireExperiment(
  db: QueryDatabase,
  projectId: string,
  experimentId: string,
  lock?: "update" | "no key update",
) {
  const experiment = await findExperiment(db, projectId, experimentId, lock);
  if (!experiment) throw experimentNotFound();
  return experiment;
}

export function getExperiment(db: Database, project: string, id: string) {
  return requireExperiment(db, readProjectId(project), readExperimentId(id));
}

export async function updateExperiment(db: Database, project: string, id: string, body: unknown) {
  const projectId = readProjectId(project);
  const experimentId = readExperimentId(id);
  const input = readExperimentUpdate(body);
  const experiment = await updateExperimentRow(db, projectId, experimentId, input);
  if (!experiment) throw experimentNotFound();
  return experiment;
}

export async function deleteExperiment(db: Database, project: string, id: string) {
  const deleted = await deleteExperimentRow(db, readProjectId(project), readExperimentId(id));
  if (!deleted) throw experimentNotFound();
}
