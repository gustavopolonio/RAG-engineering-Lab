import { and, eq } from "drizzle-orm";
import type { QueryDatabase } from "../../db/client.ts";
import { evaluationDatasets, evaluationDatasetVersions } from "../../db/schema.ts";

export async function findProjectDatasetVersion(
  db: QueryDatabase,
  projectId: string,
  datasetVersionId: string,
  lock?: "key share",
) {
  const query = db
    .select({
      datasetVersionId: evaluationDatasetVersions.id,
      datasetId: evaluationDatasets.id,
      datasetName: evaluationDatasets.name,
      version: evaluationDatasetVersions.version,
      createdAt: evaluationDatasetVersions.createdAt,
    })
    .from(evaluationDatasetVersions)
    .innerJoin(evaluationDatasets, eq(evaluationDatasets.id, evaluationDatasetVersions.datasetId))
    .where(
      and(
        eq(evaluationDatasets.projectId, projectId),
        eq(evaluationDatasetVersions.id, datasetVersionId),
      ),
    );
  const [version] = await (lock ? query.for(lock, { of: evaluationDatasetVersions }) : query);
  return version;
}
