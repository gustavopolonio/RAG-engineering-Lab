import { and, desc, eq, sql } from "drizzle-orm";
import type { QueryDatabase } from "../../db/client.ts";
import { evaluationDatasets } from "../../db/schema.ts";

function datasetScope(projectId: string, datasetId: string) {
  return and(eq(evaluationDatasets.projectId, projectId), eq(evaluationDatasets.id, datasetId));
}

export function selectEvaluationDatasets(db: QueryDatabase, projectId: string) {
  return db
    .select()
    .from(evaluationDatasets)
    .where(eq(evaluationDatasets.projectId, projectId))
    .orderBy(desc(evaluationDatasets.createdAt), evaluationDatasets.id);
}

export async function findEvaluationDataset(
  db: QueryDatabase,
  projectId: string,
  datasetId: string,
  lock?: "update",
) {
  const query = db.select().from(evaluationDatasets).where(datasetScope(projectId, datasetId));
  const [dataset] = await (lock ? query.for(lock) : query);
  return dataset;
}

export async function insertEvaluationDataset(db: QueryDatabase, projectId: string, name: string) {
  const [dataset] = await db.insert(evaluationDatasets).values({ projectId, name }).returning();
  return dataset;
}

export async function updateEvaluationDatasetName(
  db: QueryDatabase,
  projectId: string,
  datasetId: string,
  name: string,
) {
  const [dataset] = await db
    .update(evaluationDatasets)
    .set({ name, updatedAt: sql`now()` })
    .where(datasetScope(projectId, datasetId))
    .returning();
  return dataset;
}

export async function deleteEvaluationDatasetRow(
  db: QueryDatabase,
  projectId: string,
  datasetId: string,
) {
  const [dataset] = await db
    .delete(evaluationDatasets)
    .where(datasetScope(projectId, datasetId))
    .returning({ id: evaluationDatasets.id });
  return Boolean(dataset);
}
