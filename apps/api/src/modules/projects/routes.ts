import { json, Router } from "express";
import type { Database } from "../../db/client.ts";
import { createProject, deleteProject, listProjects, renameProject } from "./service.ts";

const parseJson = json();

export function createProjectsRouter(db: Database) {
  const router = Router();

  router.get("/", async (_request, response) => {
    response.json(await listProjects(db));
  });

  router.post("/", parseJson, async (request, response) => {
    const project = await createProject(db, request.body);
    response.status(201).json(project);
  });

  router.patch("/:id", parseJson, async (request, response) => {
    response.json(await renameProject(db, request.params.id, request.body));
  });

  router.delete("/:id", async (request, response) => {
    await deleteProject(db, request.params.id);
    response.status(204).end();
  });

  return router;
}
