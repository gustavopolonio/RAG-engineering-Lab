import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDatabaseTestServer } from "../../../test/database-server.ts";
import { knowledgeBases, projects } from "../../db/schema.ts";

describe("project-scoped knowledge bases with PostgreSQL", () => {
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

  it("creates, lists, renames, and deletes within the owning project", async () => {
    const [owner, other] = await database.db
      .insert(projects)
      .values([{ name: "DemoShop" }, { name: "Other project" }])
      .returning();
    const collection = `${owner.id}/knowledge-bases`;
    const otherCollection = `${other.id}/knowledge-bases`;
    const empty = await request(collection);
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual([]);

    const created = await request(collection, "POST", { name: "  Store Policies  " });
    expect(created.status).toBe(201);
    const knowledgeBase = await created.json();
    expect(knowledgeBase).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/i),
      projectId: owner.id,
      name: "Store Policies",
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
    });
    expect(await (await request(collection)).json()).toEqual([knowledgeBase]);
    expect(await (await request(otherCollection)).json()).toEqual([]);

    const wrongProject = `${otherCollection}/${knowledgeBase.id}`;
    const wrongRename = await request(wrongProject, "PATCH", { name: "Wrong project" });
    expect(wrongRename.status).toBe(404);
    expect(await wrongRename.json()).toMatchObject({ error: { code: "KNOWLEDGE_BASE_NOT_FOUND" } });
    expect((await request(wrongProject, "DELETE")).status).toBe(404);
    expect(await (await request(collection)).json()).toEqual([knowledgeBase]);

    const item = `${collection}/${knowledgeBase.id}`;
    await database.db
      .update(knowledgeBases)
      .set({ updatedAt: new Date(0) })
      .where(eq(knowledgeBases.id, knowledgeBase.id));
    const renamed = await request(item, "PATCH", { name: "Shipping and Returns" });
    expect(renamed.status).toBe(200);
    const updated = await renamed.json();
    expect(updated).toMatchObject({
      id: knowledgeBase.id,
      projectId: owner.id,
      name: "Shipping and Returns",
    });
    expect(Date.parse(updated.updatedAt)).toBeGreaterThan(0);
    expect(await (await request(collection)).json()).toEqual([updated]);

    const deleted = await request(item, "DELETE");
    expect(deleted.status).toBe(204);
    expect(await deleted.text()).toBe("");
    expect(await (await request(collection)).json()).toEqual([]);
  });

  it("rejects invalid IDs and names and returns 404 for a missing parent", async () => {
    const missingProject = `${randomUUID()}/knowledge-bases`;
    for (const response of [
      await request(missingProject),
      await request(missingProject, "POST", { name: "Store Policies" }),
    ]) {
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ error: { code: "PROJECT_NOT_FOUND" } });
    }

    const badProject = await request("invalid/knowledge-bases");
    expect(badProject.status).toBe(400);
    expect(await badProject.json()).toMatchObject({ error: { code: "INVALID_PROJECT_ID" } });

    const [project] = await database.db.insert(projects).values({ name: "Validation" }).returning();
    const collection = `${project.id}/knowledge-bases`;
    const badName = await request(collection, "POST", { name: "  " });
    expect(badName.status).toBe(400);
    expect(await badName.json()).toMatchObject({ error: { code: "INVALID_KNOWLEDGE_BASE" } });
    const badId = await request(`${collection}/invalid`, "DELETE");
    expect(badId.status).toBe(400);
    expect(await badId.json()).toMatchObject({ error: { code: "INVALID_KNOWLEDGE_BASE_ID" } });
  });

  it("removes a project's knowledge bases when the project is deleted", async () => {
    const [project] = await database.db
      .insert(projects)
      .values({ name: "Delete test" })
      .returning();
    const response = await request(`${project.id}/knowledge-bases`, "POST", { name: "Policies" });
    expect(response.status).toBe(201);
    const { id } = await response.json();

    expect((await request(project.id, "DELETE")).status).toBe(204);
    const rows = await database.db.select().from(knowledgeBases).where(eq(knowledgeBases.id, id));
    expect(rows).toEqual([]);
  });
});
