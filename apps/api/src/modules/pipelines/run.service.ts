import type OpenAI from "openai";
import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { createGroundedAnswerService } from "../generation/service.ts";
import { readExecutablePipelineConfiguration, readPipelineRunInput } from "./validation.ts";
import { getPipelineVersion } from "./version.service.ts";

export function createPipelineRunService(db: Database, client?: OpenAI) {
  const generate = createGroundedAnswerService(db, client);

  return async function runPipelineVersion(
    {
      projectId,
      pipelineId,
      versionId,
    }: { projectId: string; pipelineId: string; versionId: string },
    body: unknown,
  ) {
    const { query } = readPipelineRunInput(body);
    const version = await getPipelineVersion(db, projectId, pipelineId, versionId);
    if (!version.indexVersionId) {
      throw new ApiError(
        409,
        "PIPELINE_VERSION_UNBOUND",
        "This pipeline version has no index. Publish a new version with an index.",
      );
    }
    const configuration = readExecutablePipelineConfiguration(version.configuration);
    const result = await generate(
      { projectId, indexVersionId: version.indexVersionId, query, ...configuration.retrieval },
      configuration,
    );
    return { pipelineId: version.pipelineId, pipelineVersionId: version.id, ...result };
  };
}
