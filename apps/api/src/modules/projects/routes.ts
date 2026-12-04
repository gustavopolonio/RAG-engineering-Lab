import { json, Router } from "express";
import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { createProject, deleteProject, listProjects, renameProject } from "./service.ts";
import { readProjectId, readProjectName } from "./validation.ts";

const parseJson = json();

export function createProjectsRouter(db: Database) {
  const router = Router();

  router.get("/", async (_request, response) => {
    const result = await listProjects(db);
    response.json(result);
  });

  router.post("/", parseJson, async (request, response) => {
    const name = readProjectName(request.body);
    const project = await createProject(db, name);
    response.status(201).json(project);
  });

  router.patch("/:id", parseJson, async (request, response) => {
    const id = readProjectId(request.params.id);
    const name = readProjectName(request.body);
    const project = await renameProject(db, id, name);
    if (!project) {
      throw new ApiError(404, "PROJECT_NOT_FOUND", "Project not found.");
    }
    response.json(project);
  });

  router.delete("/:id", async (request, response) => {
    const id = readProjectId(request.params.id);
    const deleted = await deleteProject(db, id);
    if (!deleted) {
      throw new ApiError(404, "PROJECT_NOT_FOUND", "Project not found.");
    }
    response.status(204).end();
  });

  return router;
}
