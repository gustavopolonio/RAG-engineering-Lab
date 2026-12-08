import { and, desc, eq, sql } from "drizzle-orm";
import type { QueryDatabase } from "../../db/client.ts";
import { pipelines } from "../../db/schema.ts";

export function selectPipelines(db: QueryDatabase, projectId: string) {
  return db
    .select()
    .from(pipelines)
    .where(eq(pipelines.projectId, projectId))
    .orderBy(desc(pipelines.createdAt), pipelines.id);
}

function pipelineScope(projectId: string, pipelineId: string) {
  return and(eq(pipelines.projectId, projectId), eq(pipelines.id, pipelineId));
}

export async function findPipeline(
  db: QueryDatabase,
  projectId: string,
  pipelineId: string,
  lock?: "update",
) {
  const query = db.select().from(pipelines).where(pipelineScope(projectId, pipelineId));
  const [pipeline] = await (lock ? query.for(lock) : query);
  return pipeline;
}

export async function insertPipeline(db: QueryDatabase, projectId: string, name: string) {
  const [pipeline] = await db.insert(pipelines).values({ projectId, name }).returning();
  return pipeline;
}

export async function updatePipelineName(
  db: QueryDatabase,
  projectId: string,
  pipelineId: string,
  name: string,
) {
  const [pipeline] = await db
    .update(pipelines)
    .set({ name, updatedAt: sql`now()` })
    .where(pipelineScope(projectId, pipelineId))
    .returning();
  return pipeline;
}

export async function deletePipelineRow(db: QueryDatabase, projectId: string, pipelineId: string) {
  const [deleted] = await db
    .delete(pipelines)
    .where(pipelineScope(projectId, pipelineId))
    .returning({ id: pipelines.id });
  return Boolean(deleted);
}
