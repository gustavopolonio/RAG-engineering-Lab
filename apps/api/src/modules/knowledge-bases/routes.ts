import { and, desc, eq, sql } from "drizzle-orm";
import { json, Router } from "express";
import type { Database } from "../../db/client.ts";
import { knowledgeBases, projects } from "../../db/schema.ts";
import { ApiError } from "../../http/errors.ts";
import { resourceId, resourceNameInput } from "../../http/validation.ts";

type ProjectParams = { projectId: string };
type KnowledgeBaseParams = ProjectParams & { knowledgeBaseId: string };

const parseJson = json();

function readProjectId(value: string): string {
  const result = resourceId.safeParse(value);
  if (!result.success) {
    throw new ApiError(400, "INVALID_PROJECT_ID", "Project ID must be a valid UUID.");
  }
  return result.data;
}

function readKnowledgeBaseId(value: string): string {
  const result = resourceId.safeParse(value);
  if (!result.success) {
    throw new ApiError(400, "INVALID_KNOWLEDGE_BASE_ID", "Knowledge base ID must be a valid UUID.");
  }
  return result.data;
}

function readKnowledgeBaseName(body: unknown): string {
  const result = resourceNameInput.safeParse(body);
  if (!result.success) {
    throw new ApiError(
      400,
      "INVALID_KNOWLEDGE_BASE",
      "Send a JSON object with a valid, nonblank name.",
    );
  }
  return result.data.name;
}

function scopedKnowledgeBase(params: KnowledgeBaseParams) {
  return and(
    eq(knowledgeBases.projectId, readProjectId(params.projectId)),
    eq(knowledgeBases.id, readKnowledgeBaseId(params.knowledgeBaseId)),
  );
}

export function createKnowledgeBasesRouter(db: Database) {
  const router = Router({ mergeParams: true });

  router.get<ProjectParams>("/", async (request, response) => {
    const projectId = readProjectId(request.params.projectId);
    const [project] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, projectId));
    if (!project) {
      throw new ApiError(404, "PROJECT_NOT_FOUND", "Project not found.");
    }
    const result = await db
      .select()
      .from(knowledgeBases)
      .where(eq(knowledgeBases.projectId, projectId))
      .orderBy(desc(knowledgeBases.createdAt), knowledgeBases.id);
    response.json(result);
  });

  router.post<ProjectParams>("/", parseJson, async (request, response) => {
    const projectId = readProjectId(request.params.projectId);
    const name = readKnowledgeBaseName(request.body);
    const knowledgeBase = await db.transaction(async (tx) => {
      const [project] = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.id, projectId))
        .for("key share");
      if (!project) {
        throw new ApiError(404, "PROJECT_NOT_FOUND", "Project not found.");
      }
      const [created] = await tx.insert(knowledgeBases).values({ projectId, name }).returning();
      return created;
    });
    response.status(201).json(knowledgeBase);
  });

  router.patch<KnowledgeBaseParams>("/:knowledgeBaseId", parseJson, async (request, response) => {
    const condition = scopedKnowledgeBase(request.params);
    const name = readKnowledgeBaseName(request.body);
    const [updated] = await db
      .update(knowledgeBases)
      .set({ name, updatedAt: sql`now()` })
      .where(condition)
      .returning();
    if (!updated) {
      throw new ApiError(404, "KNOWLEDGE_BASE_NOT_FOUND", "Knowledge base not found.");
    }
    response.json(updated);
  });

  router.delete<KnowledgeBaseParams>("/:knowledgeBaseId", async (request, response) => {
    const [deleted] = await db
      .delete(knowledgeBases)
      .where(scopedKnowledgeBase(request.params))
      .returning({ id: knowledgeBases.id });
    if (!deleted) {
      throw new ApiError(404, "KNOWLEDGE_BASE_NOT_FOUND", "Knowledge base not found.");
    }
    response.status(204).end();
  });

  return router;
}
