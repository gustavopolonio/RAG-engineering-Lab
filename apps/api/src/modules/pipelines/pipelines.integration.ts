import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDatabaseTestServer } from "../../../test/database-server.ts";
import { pipelines, projects } from "../../db/schema.ts";

describe("project-scoped pipelines", () => {
  let database: Awaited<ReturnType<typeof startDatabaseTestServer>>;

  beforeAll(async () => {
    database = await startDatabaseTestServer();
  });

  afterAll(async () => {
    await database?.close();
  });

  function request(path: string, method = "GET", body?: object) {
    return fetch(`${database.baseUrl}/projects/${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  it("creates, lists, views, renames, and deletes pipelines within their owning project", async () => {
    const [owner, other] = await database.db
      .insert(projects)
      .values([{ name: "Support" }, { name: "Other project" }])
      .returning();
    const collection = `${owner.id}/pipelines`;
    const otherCollection = `${other.id}/pipelines`;
    const empty = await request(collection);
    expect(empty.status).toBe(200);
    await expect(empty.json()).resolves.toEqual([]);

    const created = await request(collection, "POST", { name: "  Support Baseline  " });
    expect(created.status).toBe(201);
    const pipeline = await created.json();
    expect(pipeline).toEqual({
      id: expect.any(String),
      projectId: owner.id,
      name: "Support Baseline",
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
    });
    await expect((await request(collection)).json()).resolves.toEqual([pipeline]);
    await expect((await request(otherCollection)).json()).resolves.toEqual([]);

    const foreignItem = `${otherCollection}/${pipeline.id}`;
    for (const response of [
      await request(foreignItem),
      await request(foreignItem, "PATCH", { name: "Foreign edit" }),
      await request(foreignItem, "DELETE"),
    ]) {
      expect(response.status).toBe(404);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: "PIPELINE_NOT_FOUND" },
      });
    }

    const item = `${collection}/${pipeline.id}`;
    const viewed = await request(item);
    expect(viewed.status).toBe(200);
    await expect(viewed.json()).resolves.toEqual(pipeline);

    await database.db
      .update(pipelines)
      .set({ updatedAt: new Date(0) })
      .where(eq(pipelines.id, pipeline.id));
    const renamed = await request(item, "PATCH", { name: "Support Experiment" });
    expect(renamed.status).toBe(200);
    const updated = await renamed.json();
    expect(updated).toEqual({
      ...pipeline,
      name: "Support Experiment",
      updatedAt: expect.any(String),
    });
    expect(Date.parse(updated.updatedAt)).toBeGreaterThan(0);
    await expect((await request(collection)).json()).resolves.toEqual([updated]);

    const deleted = await request(item, "DELETE");
    expect(deleted.status).toBe(204);
    await expect(deleted.text()).resolves.toBe("");
    expect((await request(item)).status).toBe(404);
    await expect((await request(collection)).json()).resolves.toEqual([]);
  });

  it("validates project and pipeline IDs and accepts only a nonblank name", async () => {
    const missingCollection = `${randomUUID()}/pipelines`;
    for (const response of [
      await request(missingCollection),
      await request(missingCollection, "POST", { name: "Baseline" }),
    ]) {
      expect(response.status).toBe(404);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: "PROJECT_NOT_FOUND" },
      });
    }

    const badProject = await request("invalid/pipelines");
    expect(badProject.status).toBe(400);
    await expect(badProject.json()).resolves.toMatchObject({
      error: { code: "INVALID_PROJECT_ID" },
    });

    const [project] = await database.db.insert(projects).values({ name: "Validation" }).returning();
    const collection = `${project.id}/pipelines`;
    const badPipeline = await request(`${collection}/invalid`);
    expect(badPipeline.status).toBe(400);
    await expect(badPipeline.json()).resolves.toMatchObject({
      error: { code: "INVALID_PIPELINE_ID" },
    });
    for (const body of [{ name: "  " }, { name: "Baseline", projectId: randomUUID() }]) {
      const invalid = await request(collection, "POST", body);
      expect(invalid.status).toBe(400);
      await expect(invalid.json()).resolves.toMatchObject({ error: { code: "INVALID_PIPELINE" } });
    }
    await expect((await request(collection)).json()).resolves.toEqual([]);
  });

  it("removes pipeline records when their project is deleted", async () => {
    const [project] = await database.db
      .insert(projects)
      .values({ name: "Temporary project" })
      .returning();
    const created = await request(`${project.id}/pipelines`, "POST", { name: "Baseline" });
    expect(created.status).toBe(201);
    const { id } = await created.json();

    expect((await request(project.id, "DELETE")).status).toBe(204);
    await expect(database.db.$count(pipelines, eq(pipelines.id, id))).resolves.toBe(0);
  });
});
