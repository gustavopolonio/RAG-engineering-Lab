import { and, desc, eq } from "drizzle-orm";
import type { QueryDatabase } from "../../db/client.ts";
import { evaluationDatasetVersions } from "../../db/schema.ts";

export function selectEvaluationDatasetVersions(db: QueryDatabase, datasetId: string) {
  return db
    .select()
    .from(evaluationDatasetVersions)
    .where(eq(evaluationDatasetVersions.datasetId, datasetId))
    .orderBy(desc(evaluationDatasetVersions.version));
}

export async function findEvaluationDatasetVersion(
  db: QueryDatabase,
  datasetId: string,
  versionId: string,
) {
  const [version] = await db
    .select()
    .from(evaluationDatasetVersions)
    .where(
      and(
        eq(evaluationDatasetVersions.datasetId, datasetId),
        eq(evaluationDatasetVersions.id, versionId),
      ),
    );
  return version;
}

export async function insertNextEvaluationDatasetVersion(db: QueryDatabase, datasetId: string) {
  const [latest] = await db
    .select({ version: evaluationDatasetVersions.version })
    .from(evaluationDatasetVersions)
    .where(eq(evaluationDatasetVersions.datasetId, datasetId))
    .orderBy(desc(evaluationDatasetVersions.version))
    .limit(1);
  const [created] = await db
    .insert(evaluationDatasetVersions)
    .values({ datasetId, version: (latest?.version ?? 0) + 1 })
    .returning();
  return created;
}
