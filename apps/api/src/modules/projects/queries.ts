import { desc, eq, sql } from "drizzle-orm";
import type { QueryDatabase } from "../../db/client.ts";
import { projects } from "../../db/schema.ts";

export async function findProject(db: QueryDatabase, projectId: string, lock?: "key share") {
  const query = db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId));
  const rows = await (lock ? query.for(lock) : query);
  return rows.at(0);
}

export function selectProjects(db: QueryDatabase) {
  return db.select().from(projects).orderBy(desc(projects.createdAt), projects.id);
}

export async function insertProject(db: QueryDatabase, name: string) {
  const [project] = await db.insert(projects).values({ name }).returning();
  return project;
}

export async function updateProjectName(db: QueryDatabase, id: string, name: string) {
  const updated = await db
    .update(projects)
    .set({ name, updatedAt: sql`now()` })
    .where(eq(projects.id, id))
    .returning();
  return updated.at(0);
}

export async function deleteProjectRow(db: QueryDatabase, id: string) {
  const [deleted] = await db
    .delete(projects)
    .where(eq(projects.id, id))
    .returning({ id: projects.id });
  return Boolean(deleted);
}
