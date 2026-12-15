import type { Database, QueryDatabase } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { defaultContextTokenBudget } from "../generation/context.ts";
import { groundedAnswerPrompt } from "../generation/prompts.ts";
import { generationSettings } from "../generation/settings.ts";
import { findProject } from "../projects/queries.ts";
import { readProjectId } from "../projects/validation.ts";
import { selectIndexChunkingOptions } from "../retrieval/index.queries.ts";
import { requireSearchableIndex } from "../retrieval/service.ts";
import { insertPipeline } from "./queries.ts";
import { requirePipeline } from "./service.ts";
import {
  readPipelineId,
  readPipelineName,
  readPipelineVersionId,
  readVersionPublication,
} from "./validation.ts";
import {
  findPipelineVersion,
  insertNextPipelineVersion,
  selectPipelineVersions,
} from "./version.queries.ts";

export async function listPipelineVersions(db: Database, project: string, pipeline: string) {
  const projectId = readProjectId(project);
  const pipelineId = readPipelineId(pipeline);
  await requirePipeline(db, projectId, pipelineId);
  return selectPipelineVersions(db, pipelineId);
}

export async function getPipelineVersion(
  db: QueryDatabase,
  project: string,
  pipeline: string,
  version: string,
  lock?: "key share",
) {
  const projectId = readProjectId(project);
  const pipelineId = readPipelineId(pipeline);
  const versionId = readPipelineVersionId(version);
  await requirePipeline(db, projectId, pipelineId);
  const found = await findPipelineVersion(db, pipelineId, versionId, lock);
  if (!found) throw new ApiError(404, "PIPELINE_VERSION_NOT_FOUND", "Pipeline version not found.");
  return found;
}

export function publishPipelineVersion(
  db: Database,
  project: string,
  pipeline: string,
  body: unknown,
) {
  const projectId = readProjectId(project);
  const pipelineId = readPipelineId(pipeline);
  const { indexVersionId, generationModel, topK, minSimilarity, promptInstructions } =
    readVersionPublication(body);
  return db.transaction(async (tx) => {
    // Lock the project before the pipeline so project deletion follows the same order.
    await findProject(tx, projectId, "key share");
    await requirePipeline(tx, projectId, pipelineId, "update");
    const index = await requireSearchableIndex(tx, projectId, indexVersionId);
    const variants = await selectIndexChunkingOptions(tx, index.id);
    return insertNextPipelineVersion(tx, pipelineId, index.id, {
      embedding: index.embedding,
      chunking: variants.length === 1 ? variants[0] : { variants },
      retrieval: { topK, minSimilarity },
      generation: {
        model: generationModel,
        maxOutputTokens: generationSettings.maxOutputTokens,
        maxContextTokens: defaultContextTokenBudget,
      },
      prompt: { ...groundedAnswerPrompt, customInstructions: promptInstructions },
    });
  });
}

export function duplicatePipelineVersion(
  db: Database,
  project: string,
  pipeline: string,
  version: string,
  body: unknown,
) {
  const projectId = readProjectId(project);
  const name = readPipelineName(body);
  return db.transaction(async (tx) => {
    await findProject(tx, projectId, "key share");
    const source = await getPipelineVersion(tx, projectId, pipeline, version, "key share");
    if (!source.indexVersionId) {
      throw new ApiError(
        409,
        "PIPELINE_VERSION_UNBOUND",
        "Publish a version with an index before duplicating this pipeline.",
      );
    }
    await requireSearchableIndex(tx, projectId, source.indexVersionId);

    const copy = await insertPipeline(tx, projectId, name);
    const firstVersion = await insertNextPipelineVersion(
      tx,
      copy.id,
      source.indexVersionId,
      source.configuration,
    );
    return { pipeline: copy, version: firstVersion };
  });
}
