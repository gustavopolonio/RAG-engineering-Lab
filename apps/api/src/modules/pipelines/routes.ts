import { json, Router } from "express";
import type OpenAI from "openai";
import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { createPipelineRunService, getPipelineRun } from "./run.service.ts";
import {
  createPipeline,
  deletePipeline,
  getPipeline,
  listPipelines,
  renamePipeline,
} from "./service.ts";
import {
  duplicatePipelineVersion,
  getPipelineVersion,
  listPipelineVersions,
  publishPipelineVersion,
} from "./version.service.ts";

type ProjectParams = { projectId: string };
type PipelineParams = ProjectParams & { pipelineId: string };
type PipelineVersionParams = PipelineParams & { versionId: string };
type PipelineRunParams = PipelineVersionParams & { runId: string };
const parseJson = json();

export function createPipelinesRouter(db: Database, client?: OpenAI) {
  const router = Router({ mergeParams: true });
  const runPipelineVersion = createPipelineRunService(db, client);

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

  router.get<PipelineParams>("/:pipelineId/versions", async (request, response) => {
    const { projectId, pipelineId } = request.params;
    response.json(await listPipelineVersions(db, projectId, pipelineId));
  });

  router.get<PipelineVersionParams>(
    "/:pipelineId/versions/:versionId",
    async (request, response) => {
      const { projectId, pipelineId, versionId } = request.params;
      response.json(await getPipelineVersion(db, projectId, pipelineId, versionId));
    },
  );

  router.post<PipelineParams>("/:pipelineId/versions", parseJson, async (request, response) => {
    const { projectId, pipelineId } = request.params;
    const version = await publishPipelineVersion(db, projectId, pipelineId, request.body);
    response.status(201).json(version);
  });

  router.post<PipelineVersionParams>(
    "/:pipelineId/versions/:versionId/duplicate",
    parseJson,
    async (request, response) => {
      const { projectId, pipelineId, versionId } = request.params;
      const copy = await duplicatePipelineVersion(
        db,
        projectId,
        pipelineId,
        versionId,
        request.body,
      );
      response.status(201).json(copy);
    },
  );

  router.post<PipelineVersionParams>(
    "/:pipelineId/versions/:versionId/runs",
    parseJson,
    async (request, response) => {
      response.set("Cache-Control", "no-store");
      if (!request.is("application/json")) {
        throw new ApiError(415, "INVALID_PIPELINE_RUN_CONTENT_TYPE", "Send application/json.");
      }
      const result = await runPipelineVersion(request.params, request.body, (runId) => {
        response.set("Pipeline-Run-Id", runId);
      });
      response.json(result);
    },
  );

  router.get<PipelineRunParams>(
    "/:pipelineId/versions/:versionId/runs/:runId",
    async (request, response) => {
      response.set("Cache-Control", "no-store");
      response.json(await getPipelineRun(db, request.params));
    },
  );

  return router;
}
