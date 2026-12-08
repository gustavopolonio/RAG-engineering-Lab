import type { Database, QueryDatabase } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { findProject } from "../projects/queries.ts";
import { readProjectId } from "../projects/validation.ts";
import {
  deletePipelineRow,
  findPipeline,
  insertPipeline,
  selectPipelines,
  updatePipelineName,
} from "./queries.ts";
import { readPipelineId, readPipelineName } from "./validation.ts";

function pipelineNotFound() {
  return new ApiError(404, "PIPELINE_NOT_FOUND", "Pipeline not found.");
}

export async function listPipelines(db: Database, id: string) {
  const projectId = readProjectId(id);
  if (!(await findProject(db, projectId))) {
    throw new ApiError(404, "PROJECT_NOT_FOUND", "Project not found.");
  }
  return selectPipelines(db, projectId);
}

export async function requirePipeline(
  db: QueryDatabase,
  projectId: string,
  pipelineId: string,
  lock?: "update",
) {
  const pipeline = await findPipeline(db, projectId, pipelineId, lock);
  if (!pipeline) throw pipelineNotFound();
  return pipeline;
}

export function getPipeline(db: Database, id: string, itemId: string) {
  return requirePipeline(db, readProjectId(id), readPipelineId(itemId));
}

export function createPipeline(db: Database, id: string, body: unknown) {
  const projectId = readProjectId(id);
  const name = readPipelineName(body);
  return db.transaction(async (tx) => {
    if (!(await findProject(tx, projectId, "key share"))) {
      throw new ApiError(404, "PROJECT_NOT_FOUND", "Project not found.");
    }
    return insertPipeline(tx, projectId, name);
  });
}

export async function renamePipeline(db: Database, id: string, itemId: string, body: unknown) {
  const projectId = readProjectId(id);
  const pipelineId = readPipelineId(itemId);
  const name = readPipelineName(body);
  const updated = await updatePipelineName(db, projectId, pipelineId, name);
  if (!updated) throw pipelineNotFound();
  return updated;
}

export async function deletePipeline(db: Database, id: string, itemId: string) {
  const projectId = readProjectId(id);
  const pipelineId = readPipelineId(itemId);
  if (!(await deletePipelineRow(db, projectId, pipelineId))) throw pipelineNotFound();
}
