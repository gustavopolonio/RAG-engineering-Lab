import { desc, eq, sql } from "drizzle-orm";
import type { Database } from "../../db/client.ts";
import { projects } from "../../db/schema.ts";

export function listProjects(db: Database) {
  return db.select().from(projects).orderBy(desc(projects.createdAt), projects.id);
}

export async function createProject(db: Database, name: string) {
  const [project] = await db.insert(projects).values({ name }).returning();
  return project;
}

export async function renameProject(db: Database, id: string, name: string) {
  const updated = await db
    .update(projects)
    .set({ name, updatedAt: sql`now()` })
    .where(eq(projects.id, id))
    .returning();
  return updated.at(0);
}

export async function deleteProject(db: Database, id: string) {
  const [deleted] = await db
    .delete(projects)
    .where(eq(projects.id, id))
    .returning({ id: projects.id });
  return Boolean(deleted);
}
