import { and, desc, eq, sql } from "drizzle-orm";
import type { QueryDatabase } from "../../db/client.ts";
import { knowledgeBases } from "../../db/schema.ts";

export function selectKnowledgeBases(db: QueryDatabase, projectId: string) {
  return db
    .select()
    .from(knowledgeBases)
    .where(eq(knowledgeBases.projectId, projectId))
    .orderBy(desc(knowledgeBases.createdAt), knowledgeBases.id);
}

export async function insertKnowledgeBase(db: QueryDatabase, projectId: string, name: string) {
  const [created] = await db.insert(knowledgeBases).values({ projectId, name }).returning();
  return created;
}

function knowledgeBaseScope(projectId: string, knowledgeBaseId: string) {
  return and(eq(knowledgeBases.projectId, projectId), eq(knowledgeBases.id, knowledgeBaseId));
}

export async function findKnowledgeBase(
  db: QueryDatabase,
  projectId: string,
  knowledgeBaseId: string,
  lock?: "key share" | "update",
) {
  const query = db
    .select({ id: knowledgeBases.id })
    .from(knowledgeBases)
    .where(knowledgeBaseScope(projectId, knowledgeBaseId));
  const rows = await (lock ? query.for(lock) : query);
  return rows.at(0);
}

export async function updateKnowledgeBaseName(
  db: QueryDatabase,
  projectId: string,
  knowledgeBaseId: string,
  name: string,
) {
  const updated = await db
    .update(knowledgeBases)
    .set({ name, updatedAt: sql`now()` })
    .where(knowledgeBaseScope(projectId, knowledgeBaseId))
    .returning();
  return updated.at(0);
}

export async function deleteKnowledgeBaseRow(
  db: QueryDatabase,
  projectId: string,
  knowledgeBaseId: string,
) {
  const [deleted] = await db
    .delete(knowledgeBases)
    .where(knowledgeBaseScope(projectId, knowledgeBaseId))
    .returning({ id: knowledgeBases.id });
  return Boolean(deleted);
}
