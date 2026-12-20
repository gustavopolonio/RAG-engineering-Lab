import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { readExecutablePipelineConfiguration } from "../pipelines/validation.ts";
import { findProject } from "../projects/queries.ts";
import { readProjectId } from "../projects/validation.ts";
import { requireSearchableIndex } from "../retrieval/service.ts";
import {
  replaceExperimentPipelineVersionRows,
  selectExperimentPipelineVersions,
  selectProjectPipelineVersions,
} from "./pipeline.queries.ts";
import { updateExperimentRow } from "./queries.ts";
import { requireExperiment } from "./service.ts";
import { readExperimentId, readExperimentPipelineVersionIds } from "./validation.ts";

export function listExperimentPipelineVersions(db: Database, project: string, id: string) {
  const projectId = readProjectId(project);
  const experimentId = readExperimentId(id);
  return db.transaction(
    async (tx) => {
      await requireExperiment(tx, projectId, experimentId);
      return selectExperimentPipelineVersions(tx, projectId, experimentId);
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

export function replaceExperimentPipelineVersions(
  db: Database,
  project: string,
  id: string,
  body: unknown,
) {
  const projectId = readProjectId(project);
  const experimentId = readExperimentId(id);
  const pipelineVersionIds = readExperimentPipelineVersionIds(body);
  return db.transaction(async (tx) => {
    // Lock the project first to serialize with its cascading deletion.
    await findProject(tx, projectId, "key share");
    await requireExperiment(tx, projectId, experimentId, "update");

    const versions = await selectProjectPipelineVersions(tx, projectId, pipelineVersionIds);
    if (versions.length !== pipelineVersionIds.length) {
      throw new ApiError(404, "PIPELINE_VERSION_NOT_FOUND", "Pipeline version not found.");
    }
    for (const version of versions) {
      if (!version.indexVersionId) {
        throw new ApiError(
          409,
          "PIPELINE_VERSION_UNBOUND",
          "Publish a pipeline version with an index.",
        );
      }
      await requireSearchableIndex(tx, projectId, version.indexVersionId);
      readExecutablePipelineConfiguration(version.configuration);
    }

    await replaceExperimentPipelineVersionRows(tx, experimentId, pipelineVersionIds);
    await updateExperimentRow(tx, projectId, experimentId, {});
    return selectExperimentPipelineVersions(tx, projectId, experimentId);
  });
}
