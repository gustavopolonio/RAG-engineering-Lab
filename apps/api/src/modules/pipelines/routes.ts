import { json, Router } from "express";
import type { Database } from "../../db/client.ts";
import {
  createPipeline,
  deletePipeline,
  getPipeline,
  listPipelines,
  renamePipeline,
} from "./service.ts";

type ProjectParams = { projectId: string };
type PipelineParams = ProjectParams & { pipelineId: string };
const parseJson = json();

export function createPipelinesRouter(db: Database) {
  const router = Router({ mergeParams: true });

  router.get<ProjectParams>("/", async (request, response) => {
    response.json(await listPipelines(db, request.params.projectId));
  });

  router.get<PipelineParams>("/:pipelineId", async (request, response) => {
    const { projectId, pipelineId } = request.params;
    response.json(await getPipeline(db, projectId, pipelineId));
  });

  router.post<ProjectParams>("/", parseJson, async (request, response) => {
    const pipeline = await createPipeline(db, request.params.projectId, request.body);
    response.status(201).json(pipeline);
  });

  router.patch<PipelineParams>("/:pipelineId", parseJson, async (request, response) => {
    const { projectId, pipelineId } = request.params;
    response.json(await renamePipeline(db, projectId, pipelineId, request.body));
  });

  router.delete<PipelineParams>("/:pipelineId", async (request, response) => {
    const { projectId, pipelineId } = request.params;
    await deletePipeline(db, projectId, pipelineId);
    response.status(204).end();
  });

  return router;
}
