import type OpenAI from "openai";
import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { createGroundedAnswerService } from "../generation/service.ts";
import { findKnowledgeBase } from "../knowledge-bases/queries.ts";
import { validateEmbeddingQuery } from "../retrieval/embedding.ts";
import { requireSearchableIndex } from "../retrieval/service.ts";
import {
  finishPipelineRun,
  insertPipelineRun,
  interruptExpiredPipelineRuns,
} from "./run.queries.ts";
import { insertPipelineRunStages, recordPipelineRunStage } from "./stage.queries.ts";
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
    validateEmbeddingQuery(query);
    const { version, index, configuration, runId } = await db.transaction(async (tx) => {
      const version = await getPipelineVersion(tx, projectId, pipelineId, versionId, "key share");
      if (!version.indexVersionId) {
        throw new ApiError(
          409,
          "PIPELINE_VERSION_UNBOUND",
          "This pipeline version has no index. Publish a new version with an index.",
        );
      }
      const configuration = readExecutablePipelineConfiguration(version.configuration);
      const index = await requireSearchableIndex(tx, projectId, version.indexVersionId);
      // Match document deletion's lock before checking availability and saving the query.
      await findKnowledgeBase(tx, projectId, index.knowledgeBaseId, "key share");
      await requireSearchableIndex(tx, projectId, index.id);
      await interruptExpiredPipelineRuns(tx, version.id);
      const runId = await insertPipelineRun(tx, {
        pipelineVersionId: version.id,
        indexVersionId: index.id,
        query,
      });
      await insertPipelineRunStages(tx, runId);
      return { version, index, configuration, runId };
    });

    try {
      const result = await generate(
        { projectId, indexVersionId: index.id, query, ...configuration.retrieval },
        configuration,
        (event) => db.transaction((tx) => recordPipelineRunStage(tx, runId, event)),
      );
      if (
        !(await finishPipelineRun(db, runId, {
          status: "completed",
          outcome: result.generation.status,
        }))
      ) {
        throw new ApiError(409, "PIPELINE_RUN_INTERRUPTED", "The pipeline run was interrupted.");
      }
      return { runId, pipelineId: version.pipelineId, pipelineVersionId: version.id, ...result };
    } catch (error) {
      await db.transaction((tx) =>
        finishPipelineRun(tx, runId, {
          status: "failed",
          failureCode: error instanceof ApiError ? error.code : "PIPELINE_RUN_FAILED",
        }),
      );
      throw error;
    }
  };
}
