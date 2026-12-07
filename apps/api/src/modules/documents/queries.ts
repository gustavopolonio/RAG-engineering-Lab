import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { QueryDatabase } from "../../db/client.ts";
import {
  documentChunks,
  documentIngestionRuns,
  documents,
  documentVersions,
  knowledgeBases,
} from "../../db/schema.ts";

export function selectKnowledgeBaseDocumentVersions(
  db: QueryDatabase,
  projectId: string,
  knowledgeBaseId: string,
) {
  const expired = sql`(${documentIngestionRuns.status} = 'processing' AND ${documentIngestionRuns.deadlineAt} <= statement_timestamp())`;
  const latest = db
    .select({
      status: sql<
        "processing" | "ready" | "failed"
      >`case when ${expired} then 'failed' else ${documentIngestionRuns.status} end`.as(
        "run_status",
      ),
      stage: documentIngestionRuns.stage,
      chunkCount: documentIngestionRuns.chunkCount,
      deadlineAt: documentIngestionRuns.deadlineAt,
      failureReason: sql<
        string | null
      >`case when ${expired} then 'interrupted' else ${documentIngestionRuns.failureReason} end`.as(
        "run_failure_reason",
      ),
    })
    .from(documentIngestionRuns)
    .where(eq(documentIngestionRuns.documentVersionId, documentVersions.id))
    .orderBy(desc(documentIngestionRuns.startedAt), documentIngestionRuns.id)
    .limit(1)
    .as("latest_run");

  return db
    .select({
      documentId: documents.id,
      documentVersionId: documentVersions.id,
      filename: documentVersions.filename,
      mediaType: documentVersions.mediaType,
      version: documentVersions.version,
      sizeBytes: documentVersions.sizeBytes,
      createdAt: documentVersions.createdAt,
      deletedAt: documentVersions.deletedAt,
      latestRun: {
        status: latest.status,
        stage: latest.stage,
        chunkCount: latest.chunkCount,
        deadlineAt: latest.deadlineAt,
        failureReason: latest.failureReason,
      },
    })
    .from(documentVersions)
    .innerJoin(documents, eq(documents.id, documentVersions.documentId))
    .innerJoin(knowledgeBases, eq(knowledgeBases.id, documents.knowledgeBaseId))
    .leftJoinLateral(latest, sql`true`)
    .where(
      and(
        eq(knowledgeBases.id, knowledgeBaseId),
        eq(knowledgeBases.projectId, projectId),
        isNull(documentVersions.storageCleanedAt),
      ),
    )
    .orderBy(desc(documentVersions.createdAt), documentVersions.id);
}

export async function reserveDocumentUpload(
  db: QueryDatabase,
  knowledgeBaseId: string,
  contentHash: string,
) {
  const [row] = await db
    .insert(documents)
    .values({ knowledgeBaseId, uploadContentHash: contentHash })
    .onConflictDoNothing({ target: [documents.knowledgeBaseId, documents.uploadContentHash] })
    .returning({ id: documents.id });
  return row;
}

export async function findDuplicateUpload(
  db: QueryDatabase,
  knowledgeBaseId: string,
  contentHash: string,
) {
  const [row] = await db
    .select({
      documentId: documents.id,
      documentVersionId: documentVersions.id,
      version: documentVersions.version,
      filename: documentVersions.filename,
      mediaType: documentVersions.mediaType,
      sizeBytes: documentVersions.sizeBytes,
    })
    .from(documents)
    .innerJoin(documentVersions, eq(documents.id, documentVersions.documentId))
    .where(
      and(
        eq(documents.knowledgeBaseId, knowledgeBaseId),
        eq(documents.uploadContentHash, contentHash),
        eq(documentVersions.version, 1),
        isNull(documentVersions.deletedAt),
      ),
    );
  return row;
}

export async function insertDocumentVersion(
  db: QueryDatabase,
  version: typeof documentVersions.$inferInsert,
) {
  const [row] = await db
    .insert(documentVersions)
    .values(version)
    .returning({ id: documentVersions.id });
  return row;
}

export async function findActiveDocumentVersion(
  db: QueryDatabase,
  projectId: string,
  knowledgeBaseId: string,
  documentVersionId: string,
  lock?: "key share" | "update",
) {
  const query = db
    .select({ storageKey: documentVersions.storageKey, mediaType: documentVersions.mediaType })
    .from(documentVersions)
    .innerJoin(documents, eq(documents.id, documentVersions.documentId))
    .innerJoin(knowledgeBases, eq(knowledgeBases.id, documents.knowledgeBaseId))
    .where(
      and(
        eq(documentVersions.id, documentVersionId),
        eq(knowledgeBases.id, knowledgeBaseId),
        eq(knowledgeBases.projectId, projectId),
        isNull(documentVersions.deletedAt),
      ),
    );
  const rows = await (lock ? query.for(lock, { of: documentVersions }) : query);
  return rows.at(0);
}

export function lockDocumentVersions(
  db: QueryDatabase,
  knowledgeBaseId: string,
  documentId: string,
  versionId?: string,
) {
  return db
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
}

export function markDocumentVersionsDeleted(db: QueryDatabase, versionIds: string[]) {
  return db
    .update(documentVersions)
    .set({ deletedAt: sql`clock_timestamp()` })
    .where(and(inArray(documentVersions.id, versionIds), isNull(documentVersions.deletedAt)));
}

export function deleteDocumentChunks(db: QueryDatabase, versionIds: string[]) {
  return db.delete(documentChunks).where(inArray(documentChunks.documentVersionId, versionIds));
}

export function releaseUploadHash(db: QueryDatabase, documentId: string) {
  return db.update(documents).set({ uploadContentHash: null }).where(eq(documents.id, documentId));
}

export function markOriginalCleaned(db: QueryDatabase, versionId: string) {
  return db
    .update(documentVersions)
    .set({ storageCleanedAt: sql`clock_timestamp()` })
    .where(and(eq(documentVersions.id, versionId), isNull(documentVersions.storageCleanedAt)));
}
