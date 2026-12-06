import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { deleteProjectRow, insertProject, selectProjects, updateProjectName } from "./queries.ts";
import { readProjectId, readProjectName } from "./validation.ts";

export function listProjects(db: Database) {
  return selectProjects(db);
}

export function createProject(db: Database, body: unknown) {
  return insertProject(db, readProjectName(body));
}

export async function renameProject(db: Database, projectId: string, body: unknown) {
  const id = readProjectId(projectId);
  const name = readProjectName(body);
  const project = await updateProjectName(db, id, name);
  if (!project) {
    throw new ApiError(404, "PROJECT_NOT_FOUND", "Project not found.");
  }
  return project;
}

export async function deleteProject(db: Database, projectId: string) {
  if (!(await deleteProjectRow(db, readProjectId(projectId)))) {
    throw new ApiError(404, "PROJECT_NOT_FOUND", "Project not found.");
  }
}
