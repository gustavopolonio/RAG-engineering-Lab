import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDatabaseTestServer } from "../../../test/database-server.ts";
import { projects } from "../../db/schema.ts";

describe("project CRUD with PostgreSQL", () => {
  let database: Awaited<ReturnType<typeof startDatabaseTestServer>>;

  beforeAll(async () => {
    database = await startDatabaseTestServer();
  });

  afterAll(async () => {
    await database?.close();
  });

  function request(path: string, method = "GET", body?: string) {
    return fetch(`${database.baseUrl}/projects${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body,
    });
  }

  it("lists, creates, renames, and deletes a persisted project", async () => {
    const empty = await request("");
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual([]);

    const created = await request("", "POST", JSON.stringify({ name: "  DemoShop  " }));
    expect(created.status).toBe(201);
    const project = await created.json();
    expect(project).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/i),
      name: "DemoShop",
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
    });
    const listed = await request("");
    expect(await listed.json()).toEqual([project]);

    const oldTimestamp = new Date(0);
    await database.db
      .update(projects)
      .set({ updatedAt: oldTimestamp })
      .where(eq(projects.id, project.id));
    const renamed = await request(
      `/${project.id}`,
      "PATCH",
      JSON.stringify({ name: "DemoShop Lab" }),
    );
    expect(renamed.status).toBe(200);
    const updated = await renamed.json();
    expect(updated).toMatchObject({
      id: project.id,
      name: "DemoShop Lab",
      createdAt: project.createdAt,
    });
    expect(Date.parse(updated.updatedAt)).toBeGreaterThan(oldTimestamp.getTime());
    const [persisted] = await database.db
      .select()
      .from(projects)
      .where(eq(projects.id, project.id));
    expect(persisted.name).toBe("DemoShop Lab");

    const deleted = await request(`/${project.id}`, "DELETE");
    expect(deleted.status).toBe(204);
    expect(await deleted.text()).toBe("");
    expect(await database.db.select().from(projects)).toEqual([]);
  });

  it.each([
    ["POST", "", 400, "INVALID_PROJECT", '{"name":"   "}'],
    ["POST", "", 400, "INVALID_PROJECT", '{"name":"DemoShop","id":"override"}'],
    ["POST", "", 400, "INVALID_PROJECT", '{"name":"Demo\\u0000Shop"}'],
    ["POST", "", 400, "INVALID_JSON", '{"name":'],
    ["PATCH", "/bad-id", 400, "INVALID_PROJECT_ID", '{"name":"DemoShop"}'],
    ["DELETE", "/bad-id", 400, "INVALID_PROJECT_ID", undefined],
    ["PATCH", `/${randomUUID()}`, 404, "PROJECT_NOT_FOUND", '{"name":"DemoShop"}'],
    ["DELETE", `/${randomUUID()}`, 404, "PROJECT_NOT_FOUND", undefined],
  ])("%s /projects%s returns %s", async (method, path, status, code, body) => {
    const response = await request(path, method, body);
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ error: { code } });
  });
});
