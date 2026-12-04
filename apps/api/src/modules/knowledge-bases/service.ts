import { and, desc, eq, sql } from "drizzle-orm";
import type { Database } from "../../db/client.ts";
import { knowledgeBases, projects } from "../../db/schema.ts";

export async function listKnowledgeBases(db: Database, projectId: string) {
  const [project] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.id, projectId));
  if (!project) {
    return undefined;
  }

  return db
    .select()
    .from(knowledgeBases)
    .where(eq(knowledgeBases.projectId, projectId))
    .orderBy(desc(knowledgeBases.createdAt), knowledgeBases.id);
}

export function createKnowledgeBase(db: Database, projectId: string, name: string) {
  return db.transaction(async (tx) => {
    const [project] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, projectId))
      .for("key share");
    if (!project) {
      return undefined;
    }

    const [created] = await tx.insert(knowledgeBases).values({ projectId, name }).returning();
    return created;
  });
}

function knowledgeBaseScope(projectId: string, knowledgeBaseId: string) {
  return and(eq(knowledgeBases.projectId, projectId), eq(knowledgeBases.id, knowledgeBaseId));
}

export async function findKnowledgeBase(
  db: Pick<Database, "select">,
  projectId: string,
  knowledgeBaseId: string,
  lockForUpload = false,
) {
  const query = db
    .select({ id: knowledgeBases.id })
    .from(knowledgeBases)
    .where(knowledgeBaseScope(projectId, knowledgeBaseId));
  const rows = await (lockForUpload ? query.for("key share") : query);
  return rows.at(0);
}

export async function renameKnowledgeBase(
  db: Database,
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

export async function deleteKnowledgeBase(
  db: Database,
  projectId: string,
  knowledgeBaseId: string,
) {
  const [deleted] = await db
    .delete(knowledgeBases)
    .where(knowledgeBaseScope(projectId, knowledgeBaseId))
    .returning({ id: knowledgeBases.id });
  return Boolean(deleted);
}
