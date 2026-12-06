import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Database } from "../../db/client.ts";
import {
  documentChunks,
  documentIngestionRuns,
  documents,
  documentVersions,
  knowledgeBases,
} from "../../db/schema.ts";
import { removeOriginalDocument } from "./storage.ts";

export async function deleteDocument(
  db: Database,
  storageDirectory: string,
  projectId: string,
  knowledgeBaseId: string,
  documentId: string,
  versionId?: string,
) {
  const pending = await db.transaction(async (tx) => {
    // Order this operation with uploads before releasing the initial upload's digest.
    const [knowledgeBase] = await tx
      .select({ id: knowledgeBases.id })
      .from(knowledgeBases)
      .where(and(eq(knowledgeBases.id, knowledgeBaseId), eq(knowledgeBases.projectId, projectId)))
      .for("update");
    if (!knowledgeBase) return undefined;

    const versions = await tx
      .select({
        id: documentVersions.id,
        version: documentVersions.version,
        storageKey: documentVersions.storageKey,
        storageCleanedAt: documentVersions.storageCleanedAt,
      })
      .from(documentVersions)
      .innerJoin(documents, eq(documents.id, documentVersions.documentId))
      .where(
        and(
          eq(documents.id, documentId),
          eq(documents.knowledgeBaseId, knowledgeBaseId),
          versionId ? eq(documentVersions.id, versionId) : undefined,
        ),
      )
      .for("update", { of: documentVersions });
    if (versions.length === 0) return undefined;

    const versionIds = versions.map(({ id }) => id);
    await tx
      .update(documentVersions)
      .set({ deletedAt: sql`clock_timestamp()` })
      .where(and(inArray(documentVersions.id, versionIds), isNull(documentVersions.deletedAt)));
    await tx.delete(documentChunks).where(inArray(documentChunks.documentVersionId, versionIds));
    await tx
      .update(documentIngestionRuns)
      .set({ status: "failed", failureReason: "interrupted", finishedAt: sql`clock_timestamp()` })
      .where(
        and(
          inArray(documentIngestionRuns.documentVersionId, versionIds),
          eq(documentIngestionRuns.status, "processing"),
        ),
      );

    if (versions.some(({ version }) => version === 1)) {
      await tx
        .update(documents)
        .set({ uploadContentHash: null })
        .where(eq(documents.id, documentId));
    }
    return versions.filter(({ storageCleanedAt }) => storageCleanedAt === null);
  });
  if (!pending) return false;

  // The tombstone is committed before unlinking. Retrying safely handles an already absent file.
  for (const version of pending) {
    await removeOriginalDocument(storageDirectory, version.storageKey);
    await db
      .update(documentVersions)
      .set({ storageCleanedAt: sql`clock_timestamp()` })
      .where(and(eq(documentVersions.id, version.id), isNull(documentVersions.storageCleanedAt)));
  }
  return true;
}
