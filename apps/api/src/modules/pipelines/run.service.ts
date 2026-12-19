import type OpenAI from "openai";
import type { ProviderCall } from "../../ai/telemetry.ts";
import type { Database, QueryDatabase } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import type { PipelineProviderStage } from "../generation/contracts.ts";
import { createGroundedAnswerService } from "../generation/service.ts";
import { findKnowledgeBase } from "../knowledge-bases/queries.ts";
import { readProjectId } from "../projects/validation.ts";
import { validateEmbeddingQuery } from "../retrieval/embedding.ts";
import { selectIndexedChunksById } from "../retrieval/queries.ts";
import { requireSearchableIndex } from "../retrieval/service.ts";
import {
  finishPipelineRun,
  findPipelineRun,
  insertPipelineRun,
  interruptExpiredPipelineRuns,
} from "./run.queries.ts";
import { insertPipelineRunStages, recordPipelineRunStage } from "./stage.queries.ts";
import {
  readExecutablePipelineConfiguration,
  readPipelineId,
  readPipelineRunId,
  readPipelineRunInput,
  readPipelineVersionId,
  savedContextDetails,
  savedGenerationDetails,
  savedRetrievalConfiguration,
  savedRetrievalDetails,
} from "./validation.ts";
import { getPipelineVersion } from "./version.service.ts";

type RunParams = { projectId: string; pipelineId: string; versionId: string };

async function readSavedMatches(db: QueryDatabase, indexVersionId: string, details: unknown) {
  const parsed = savedRetrievalDetails.safeParse(details);
  if (!parsed.success) return null;
  const ranked = parsed.data.matches;
  if (ranked.length === 0) return [];

  const chunks = await selectIndexedChunksById(
    db,
    indexVersionId,
    ranked.map(({ chunkId }) => chunkId),
  );
  const byId = new Map(chunks.map((chunk) => [chunk.chunkId, chunk]));
  const matches = [];
  for (const reference of ranked) {
    const chunk = byId.get(reference.chunkId);
    if (chunk?.documentVersionId !== reference.documentVersionId) return null;
    matches.push({ ...chunk, similarity: reference.similarity });
  }
  return matches;
}

export function getPipelineRun(db: Database, params: RunParams & { runId: string }) {
  const scope = {
    projectId: readProjectId(params.projectId),
    pipelineId: readPipelineId(params.pipelineId),
    versionId: readPipelineVersionId(params.versionId),
    runId: readPipelineRunId(params.runId),
  };
  return db.transaction(
    async (tx) => {
      const run = await findPipelineRun(tx, scope);
      if (!run) throw new ApiError(404, "PIPELINE_RUN_NOT_FOUND", "Pipeline run not found.");
      const {
        redacted,
        retrieval,
        context,
        generation,
        startedAt,
        finishedAt,
        configuration,
        ...summary
      } = run;
      const savedConfiguration = savedRetrievalConfiguration.safeParse(configuration);
      const matches =
        !redacted && retrieval?.status === "completed"
          ? await readSavedMatches(tx, run.indexVersionId, retrieval.details)
          : null;
      const savedContext =
        !redacted && context?.status === "completed"
          ? savedContextDetails.safeParse(context.details)
          : undefined;
      const savedGeneration =
        !redacted && generation?.status === "completed"
          ? savedGenerationDetails.safeParse(generation.details)
          : undefined;
      return {
        ...summary,
        durationMs: finishedAt ? Math.max(0, finishedAt.getTime() - startedAt.getTime()) : null,
        retrieval: {
          status: retrieval?.status ?? "unavailable",
          reasonCode: redacted ? "INDEX_VERSION_UNAVAILABLE" : (retrieval?.reasonCode ?? null),
          settings: savedConfiguration.success
            ? { metric: "cosine", ...savedConfiguration.data.retrieval }
            : null,
          matchCount: matches?.length ?? null,
          matches,
        },
        context: {
          status: context?.status ?? "unavailable",
          reasonCode: redacted ? "INDEX_VERSION_UNAVAILABLE" : (context?.reasonCode ?? null),
          sources: savedContext?.success ? savedContext.data.sources : null,
        },
        generation: {
          status: generation?.status ?? "unavailable",
          reasonCode: redacted ? "INDEX_VERSION_UNAVAILABLE" : (generation?.reasonCode ?? null),
          result: savedGeneration?.success ? savedGeneration.data.generation : null,
        },
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

export function createPipelineRunService(db: Database, client?: OpenAI) {
  const generate = createGroundedAnswerService(db, client);

  return async function runPipelineVersion(
    { projectId, pipelineId, versionId }: RunParams,
    body: unknown,
    onRunCreated: (runId: string) => void | Promise<void>,
    recordProviderCall?: (stage: PipelineProviderStage, call: ProviderCall) => void,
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
      await onRunCreated(runId);
      const result = await generate(
        { projectId, indexVersionId: index.id, query, ...configuration.retrieval },
        configuration,
        (event) => db.transaction((tx) => recordPipelineRunStage(tx, runId, event)),
        recordProviderCall,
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
