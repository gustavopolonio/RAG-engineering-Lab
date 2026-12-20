import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDatabaseTestServer } from "../../../test/database-server.ts";
import { experiments, projects } from "../../db/schema.ts";

describe("experiment management", () => {
  let database: Awaited<ReturnType<typeof startDatabaseTestServer>>;

  beforeAll(async () => {
    database = await startDatabaseTestServer();
  });

  afterAll(async () => {
    await database?.close();
  });

  function request(path: string, method = "GET", body?: unknown) {
    return fetch(`${database.baseUrl}/projects/${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  async function createProject(name: string) {
    const [project] = await database.db.insert(projects).values({ name }).returning();
    return project.id;
  }

  it("creates, lists, views, updates, and deletes experiments within a project", async () => {
    const projectId = await createProject("Experiment CRUD");
    const path = `${projectId}/experiments`;
    const created = await request(path, "POST", {
      name: "  Compare Top K  ",
      description: "  Test the effect on recall.  ",
    });
    expect(created.status).toBe(201);
    const experiment = await created.json();
    expect(experiment).toEqual({
      id: expect.any(String),
      projectId,
      name: "Compare Top K",
      description: "Test the effect on recall.",
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
    });
    expect(experiment.updatedAt).toBe(experiment.createdAt);
    const itemPath = `${path}/${experiment.id}`;
    const viewed = await request(itemPath);
    expect(viewed.status).toBe(200);
    expect(await viewed.json()).toEqual(experiment);

    const secondResponse = await request(path, "POST", { name: "Compare chunk sizes" });
    expect(secondResponse.status).toBe(201);
    const second = await secondResponse.json();
    expect(second.description).toBeNull();
    const listing = await request(path);
    expect(listing.status).toBe(200);
    expect(await listing.json()).toEqual([second, experiment]);

    const renamedResponse = await request(itemPath, "PATCH", { name: "  Retrieval settings  " });
    expect(renamedResponse.status).toBe(200);
    const renamed = await renamedResponse.json();
    expect(renamed).toMatchObject({
      id: experiment.id,
      projectId,
      createdAt: experiment.createdAt,
      name: "Retrieval settings",
      description: experiment.description,
    });
    expect(Date.parse(renamed.updatedAt)).toBeGreaterThan(Date.parse(experiment.updatedAt));

    const described = await request(itemPath, "PATCH", { description: "  Recall vs precision  " });
    expect(described.status).toBe(200);
    expect(await described.json()).toMatchObject({
      name: renamed.name,
      description: "Recall vs precision",
    });

    const cleared = await request(itemPath, "PATCH", { description: null });
    expect(cleared.status).toBe(200);
    expect(await cleared.json()).toMatchObject({ name: renamed.name, description: null });

    expect((await request(itemPath, "DELETE")).status).toBe(204);
    expect((await request(itemPath)).status).toBe(404);
    expect((await request(itemPath, "DELETE")).status).toBe(404);
    expect(await (await request(path)).json()).toEqual([second]);
  });

  it("isolates experiment collection and item operations by project", async () => {
    const projectId = await createProject("Experiment owner");
    const foreignId = await createProject("Other project");
    const [experiment] = await database.db
      .insert(experiments)
      .values({ projectId, name: "Private comparison" })
      .returning();
    const path = `${foreignId}/experiments`;
    expect(await (await request(path)).json()).toEqual([]);
    const itemPath = `${path}/${experiment.id}`;

    for (const [method, body] of [
      ["GET", undefined],
      ["PATCH", { name: "Renamed" }],
      ["DELETE", undefined],
    ] as const) {
      const response = await request(itemPath, method, body);
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ error: { code: "EXPERIMENT_NOT_FOUND" } });
    }
    const [saved] = await database.db
      .select()
      .from(experiments)
      .where(eq(experiments.id, experiment.id));
    expect(saved).toEqual(experiment);
  });

  it("rejects invalid inputs and missing projects without changing stored records", async () => {
    const projectId = await createProject("Experiment validation");
    const path = `${projectId}/experiments`;
    const [experiment] = await database.db
      .insert(experiments)
      .values({ projectId, name: "Valid experiment" })
      .returning();
    const itemPath = `${path}/${experiment.id}`;
    const invalidBodies = [
      { name: "" },
      { name: "  " },
      { name: 123 },
      { name: null },
      { name: "Invalid\u0000name" },
      { name: "Invalid\ud800" },
      { name: "Experiment", description: false },
      { name: "Experiment", description: " " },
      { name: "Experiment", description: "Invalid\u0000description" },
      { name: "Experiment", description: "Invalid\ud800" },
      { name: "Experiment", projectId },
      [],
      null,
      {},
    ];
    for (const body of invalidBodies) {
      const response = await request(path, "POST", body);
      expect(response.status).toBe(400);
    }
    expect((await request(path, "POST", { description: "No name" })).status).toBe(400);
    for (const body of invalidBodies) {
      expect((await request(itemPath, "PATCH", body)).status).toBe(400);
    }
    expect((await request("invalid/experiments")).status).toBe(400);
    expect((await request(`${path}/invalid`)).status).toBe(400);
    expect((await request(`${path}/${randomUUID()}`)).status).toBe(404);

    const missing = `${randomUUID()}/experiments`;
    expect((await request(missing)).status).toBe(404);
    const response = await request(missing, "POST", { name: "Missing" });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: "PROJECT_NOT_FOUND" } });
    const malformed = await fetch(`${database.baseUrl}/projects/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '{"name":',
    });
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toMatchObject({ error: { code: "INVALID_JSON" } });
    expect(
      await database.db.select().from(experiments).where(eq(experiments.projectId, projectId)),
    ).toEqual([experiment]);
  });

  it("cascades experiments when the owning project is deleted", async () => {
    const projectId = await createProject("Experiment cleanup");
    const otherId = await createProject("Preserved project");
    const [first, second] = await database.db
      .insert(experiments)
      .values([
        { projectId, name: "Comparison" },
        { projectId: otherId, name: "Other comparison" },
      ])
      .returning();
    expect((await request(projectId, "DELETE")).status).toBe(204);
    expect(
      await database.db.select().from(experiments).where(eq(experiments.id, first.id)),
    ).toEqual([]);
    expect(
      await database.db.select().from(experiments).where(eq(experiments.id, second.id)),
    ).toEqual([second]);
  });
});
