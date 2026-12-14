import { and, desc, eq, exists, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { QueryDatabase } from "../../db/client.ts";
import {
  documentChunks,
  documentIngestionRuns,
  documents,
  documentVersions,
  indexVersionMembers,
  indexVersions,
  knowledgeBases,
} from "../../db/schema.ts";

export function selectPublishableRuns(
  db: QueryDatabase,
  knowledgeBaseId: string,
  runIds?: string[],
) {
  return db
    .select({
      id: documentIngestionRuns.id,
      documentId: documentVersions.documentId,
      documentVersionId: documentIngestionRuns.documentVersionId,
      filename: documentVersions.filename,
      version: documentVersions.version,
      processingVersion: documentIngestionRuns.processingVersion,
      embeddingModel: documentIngestionRuns.embeddingModel,
      sizeTokens: documentIngestionRuns.sizeTokens,
      overlapTokens: documentIngestionRuns.overlapTokens,
      startedAt: documentIngestionRuns.startedAt,
    })
    .from(documentIngestionRuns)
    .innerJoin(documentVersions, eq(documentVersions.id, documentIngestionRuns.documentVersionId))
    .innerJoin(documents, eq(documents.id, documentVersions.documentId))
    .where(
      and(
        runIds === undefined ? undefined : inArray(documentIngestionRuns.id, runIds),
        eq(documents.knowledgeBaseId, knowledgeBaseId),
        eq(documentIngestionRuns.status, "ready"),
        isNull(documentVersions.deletedAt),
      ),
    )
    .orderBy(
      documentIngestionRuns.documentVersionId,
      desc(documentIngestionRuns.startedAt),
      documentIngestionRuns.id,
    );
}

export function selectKnowledgeBaseIndexMembers(db: QueryDatabase, knowledgeBaseId: string) {
  return db
    .select({
      index: {
        indexVersionId: indexVersions.id,
        embeddingModel: indexVersions.embeddingModel,
        dimensions: indexVersions.dimensions,
        createdAt: indexVersions.createdAt,
      },
      member: {
        ingestionRunId: documentIngestionRuns.id,
        filename: documentVersions.filename,
        version: documentVersions.version,
        sizeTokens: documentIngestionRuns.sizeTokens,
        overlapTokens: documentIngestionRuns.overlapTokens,
      },
      deletedAt: documentVersions.deletedAt,
    })
    .from(indexVersions)
    .innerJoin(indexVersionMembers, eq(indexVersionMembers.indexVersionId, indexVersions.id))
    .innerJoin(
      documentIngestionRuns,
      eq(documentIngestionRuns.id, indexVersionMembers.ingestionRunId),
    )
    .innerJoin(documentVersions, eq(documentVersions.id, documentIngestionRuns.documentVersionId))
    .where(eq(indexVersions.knowledgeBaseId, knowledgeBaseId))
    .orderBy(
      desc(indexVersions.createdAt),
      indexVersions.id,
      documentVersions.filename,
      documentIngestionRuns.id,
    );
}

export async function findIndexByFingerprint(
  db: QueryDatabase,
  knowledgeBaseId: string,
  fingerprint: string,
) {
  const [index] = await db
    .select()
    .from(indexVersions)
    .where(
      and(
        eq(indexVersions.knowledgeBaseId, knowledgeBaseId),
        eq(indexVersions.fingerprint, fingerprint),
      ),
    );
  return index;
}

export function selectIndexChunkingOptions(db: QueryDatabase, indexVersionId: string) {
  return db
    .select({
      sizeTokens: documentIngestionRuns.sizeTokens,
      overlapTokens: documentIngestionRuns.overlapTokens,
    })
    .from(indexVersionMembers)
    .innerJoin(
      documentIngestionRuns,
      eq(documentIngestionRuns.id, indexVersionMembers.ingestionRunId),
    )
    .where(eq(indexVersionMembers.indexVersionId, indexVersionId))
    .groupBy(documentIngestionRuns.sizeTokens, documentIngestionRuns.overlapTokens)
    .orderBy(documentIngestionRuns.sizeTokens, documentIngestionRuns.overlapTokens);
}

export async function insertIndexVersion(
  db: QueryDatabase,
  values: typeof indexVersions.$inferInsert,
  runIds: string[],
) {
  const [index] = await db.insert(indexVersions).values(values).returning();
  await db
    .insert(indexVersionMembers)
    .values(runIds.map((ingestionRunId) => ({ indexVersionId: index.id, ingestionRunId })));
  return index;
}

export async function findProjectIndex(
  db: QueryDatabase,
  projectId: string,
  indexVersionId: string,
) {
  const deletedSource = db
    .select({ present: sql`1` })
    .from(indexVersionMembers)
    .innerJoin(
      documentIngestionRuns,
      eq(documentIngestionRuns.id, indexVersionMembers.ingestionRunId),
    )
    .innerJoin(documentVersions, eq(documentVersions.id, documentIngestionRuns.documentVersionId))
    .where(
      and(
        eq(indexVersionMembers.indexVersionId, indexVersions.id),
        isNotNull(documentVersions.deletedAt),
      ),
    );

  const [index] = await db
    .select({
      id: indexVersions.id,
      knowledgeBaseId: indexVersions.knowledgeBaseId,
      embeddingModel: indexVersions.embeddingModel,
      dimensions: indexVersions.dimensions,
      unavailable: sql<boolean>`${exists(deletedSource)}`,
    })
    .from(indexVersions)
    .innerJoin(knowledgeBases, eq(knowledgeBases.id, indexVersions.knowledgeBaseId))
    .where(and(eq(indexVersions.id, indexVersionId), eq(knowledgeBases.projectId, projectId)));
  return index;
}

export function indexChunkScope(db: QueryDatabase, indexVersionId: string) {
  return exists(
    db
      .select({ present: sql`1` })
      .from(indexVersionMembers)
      .innerJoin(
        documentIngestionRuns,
        eq(documentIngestionRuns.id, indexVersionMembers.ingestionRunId),
      )
      .where(
        and(
          eq(indexVersionMembers.indexVersionId, indexVersionId),
          eq(documentIngestionRuns.documentVersionId, documentChunks.documentVersionId),
          eq(documentIngestionRuns.processingVersion, documentChunks.processingVersion),
          eq(documentIngestionRuns.embeddingModel, documentChunks.embeddingModel),
          eq(documentIngestionRuns.sizeTokens, documentChunks.sizeTokens),
          eq(documentIngestionRuns.overlapTokens, documentChunks.overlapTokens),
        ),
      ),
  );
}
