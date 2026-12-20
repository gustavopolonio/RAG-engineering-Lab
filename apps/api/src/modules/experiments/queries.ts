import { and, desc, eq, sql } from "drizzle-orm";
import type { QueryDatabase } from "../../db/client.ts";
import { experiments } from "../../db/schema.ts";
import type { ExperimentInput, ExperimentUpdate } from "./validation.ts";

function experimentScope(projectId: string, experimentId: string) {
  return and(eq(experiments.projectId, projectId), eq(experiments.id, experimentId));
}

export function selectExperiments(db: QueryDatabase, projectId: string) {
  return db
    .select()
    .from(experiments)
    .where(eq(experiments.projectId, projectId))
    .orderBy(desc(experiments.createdAt), experiments.id);
}

export async function findExperiment(
  db: QueryDatabase,
  projectId: string,
  experimentId: string,
  lock?: "update" | "no key update",
) {
  const query = db.select().from(experiments).where(experimentScope(projectId, experimentId));
  const [experiment] = await (lock ? query.for(lock) : query);
  return experiment;
}

export async function insertExperiment(
  db: QueryDatabase,
  projectId: string,
  input: ExperimentInput,
) {
  const [experiment] = await db
    .insert(experiments)
    .values({ projectId, ...input })
    .returning();
  return experiment;
}

export async function updateExperimentRow(
  db: QueryDatabase,
  projectId: string,
  experimentId: string,
  input: ExperimentUpdate,
) {
  const [experiment] = await db
    .update(experiments)
    .set({ ...input, updatedAt: sql`now()` })
    .where(experimentScope(projectId, experimentId))
    .returning();
  return experiment;
}

export async function setExperimentDatasetVersion(
  db: QueryDatabase,
  projectId: string,
  experimentId: string,
  datasetVersionId: string | null,
) {
  await db
    .update(experiments)
    .set({ datasetVersionId, updatedAt: sql`now()` })
    .where(experimentScope(projectId, experimentId));
}

export async function deleteExperimentRow(
  db: QueryDatabase,
  projectId: string,
  experimentId: string,
) {
  const [experiment] = await db
    .delete(experiments)
    .where(experimentScope(projectId, experimentId))
    .returning({ id: experiments.id });
  return Boolean(experiment);
}
