import { desc, eq, sql } from "drizzle-orm";
import { json, Router } from "express";
import type { Database } from "../../db/client.ts";
import { projects } from "../../db/schema.ts";
import { ApiError } from "../../http/errors.ts";
import { resourceId, resourceNameInput } from "../../http/validation.ts";

const parseJson = json();

function readProjectName(body: unknown): string {
  const result = resourceNameInput.safeParse(body);
  if (!result.success) {
    throw new ApiError(400, "INVALID_PROJECT", "Send a JSON object with a valid, nonblank name.");
  }
  return result.data.name;
}

function readProjectId(value: string): string {
  const result = resourceId.safeParse(value);
  if (!result.success) {
    throw new ApiError(400, "INVALID_PROJECT_ID", "Project ID must be a valid UUID.");
  }
  return result.data;
}

export function createProjectsRouter(db: Database) {
  const router = Router();

  router.get("/", async (_request, response) => {
    const result = await db.select().from(projects).orderBy(desc(projects.createdAt), projects.id);
    response.json(result);
  });

  router.post("/", parseJson, async (request, response) => {
    const name = readProjectName(request.body);
    const [project] = await db.insert(projects).values({ name }).returning();
    response.status(201).json(project);
  });

  router.patch("/:id", parseJson, async (request, response) => {
    const id = readProjectId(request.params.id);
    const name = readProjectName(request.body);
    const [project] = await db
      .update(projects)
      .set({ name, updatedAt: sql`now()` })
      .where(eq(projects.id, id))
      .returning();
    if (!project) {
      throw new ApiError(404, "PROJECT_NOT_FOUND", "Project not found.");
    }
    response.json(project);
  });

  router.delete("/:id", async (request, response) => {
    const id = readProjectId(request.params.id);
    const [deleted] = await db
      .delete(projects)
      .where(eq(projects.id, id))
      .returning({ id: projects.id });
    if (!deleted) {
      throw new ApiError(404, "PROJECT_NOT_FOUND", "Project not found.");
    }
    response.status(204).end();
  });

  return router;
}
