import { and, desc, eq } from "drizzle-orm";
import type { QueryDatabase } from "../../db/client.ts";
import { pipelineVersions } from "../../db/schema.ts";

export function selectPipelineVersions(db: QueryDatabase, pipelineId: string) {
  return db
    .select()
    .from(pipelineVersions)
    .where(eq(pipelineVersions.pipelineId, pipelineId))
    .orderBy(desc(pipelineVersions.version));
}

export async function findPipelineVersion(
  db: QueryDatabase,
  pipelineId: string,
  versionId: string,
  lock?: "key share",
) {
  const query = db
    .select()
    .from(pipelineVersions)
    .where(and(eq(pipelineVersions.pipelineId, pipelineId), eq(pipelineVersions.id, versionId)));
  const [version] = await (lock ? query.for(lock) : query);
  return version;
}

export async function insertNextPipelineVersion(
  db: QueryDatabase,
  pipelineId: string,
  indexVersionId: string,
  configuration: unknown,
) {
  const [latest] = await db
    .select({ version: pipelineVersions.version })
    .from(pipelineVersions)
    .where(eq(pipelineVersions.pipelineId, pipelineId))
    .orderBy(desc(pipelineVersions.version))
    .limit(1);
  const [created] = await db
    .insert(pipelineVersions)
    .values({
      pipelineId,
      indexVersionId,
      version: (latest?.version ?? 0) + 1,
      configuration,
    })
    .returning();
  return created;
}
