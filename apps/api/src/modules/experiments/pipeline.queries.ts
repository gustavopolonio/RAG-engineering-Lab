import { and, eq, inArray } from "drizzle-orm";
import type { QueryDatabase } from "../../db/client.ts";
import { experimentPipelineVersions, pipelines, pipelineVersions } from "../../db/schema.ts";

const pipelineVersionFields = {
  pipelineVersionId: pipelineVersions.id,
  pipelineId: pipelines.id,
  pipelineName: pipelines.name,
  version: pipelineVersions.version,
  indexVersionId: pipelineVersions.indexVersionId,
  configuration: pipelineVersions.configuration,
};

export function selectProjectPipelineVersions(
  db: QueryDatabase,
  projectId: string,
  pipelineVersionIds: string[],
) {
  return db
    .select({
      id: pipelineVersions.id,
      indexVersionId: pipelineVersions.indexVersionId,
      configuration: pipelineVersions.configuration,
    })
    .from(pipelineVersions)
    .innerJoin(pipelines, eq(pipelines.id, pipelineVersions.pipelineId))
    .where(
      and(eq(pipelines.projectId, projectId), inArray(pipelineVersions.id, pipelineVersionIds)),
    )
    .orderBy(pipelineVersions.id)
    .for("key share", { of: pipelineVersions });
}

export function selectExperimentPipelineVersions(
  db: QueryDatabase,
  projectId: string,
  experimentId: string,
) {
  return db
    .select(pipelineVersionFields)
    .from(experimentPipelineVersions)
    .innerJoin(
      pipelineVersions,
      eq(pipelineVersions.id, experimentPipelineVersions.pipelineVersionId),
    )
    .innerJoin(pipelines, eq(pipelines.id, pipelineVersions.pipelineId))
    .where(
      and(
        eq(experimentPipelineVersions.experimentId, experimentId),
        eq(pipelines.projectId, projectId),
      ),
    )
    .orderBy(pipelines.id, pipelineVersions.version);
}

export function selectComparedPipelineVersions(
  db: QueryDatabase,
  projectId: string,
  pipelineVersionIds: string[],
) {
  return db
    .select(pipelineVersionFields)
    .from(pipelineVersions)
    .innerJoin(pipelines, eq(pipelines.id, pipelineVersions.pipelineId))
    .where(
      and(eq(pipelines.projectId, projectId), inArray(pipelineVersions.id, pipelineVersionIds)),
    );
}

export async function replaceExperimentPipelineVersionRows(
  db: QueryDatabase,
  experimentId: string,
  pipelineVersionIds: string[],
) {
  await db
    .delete(experimentPipelineVersions)
    .where(eq(experimentPipelineVersions.experimentId, experimentId));
  if (pipelineVersionIds.length > 0) {
    await db
      .insert(experimentPipelineVersions)
      .values(pipelineVersionIds.map((pipelineVersionId) => ({ experimentId, pipelineVersionId })));
  }
}
