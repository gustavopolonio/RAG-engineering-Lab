import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { createDatabase } from "../src/db/client.ts";
import { projects } from "../src/db/schema.ts";
import { logger } from "../src/logger.ts";
import { startHttpTestServer } from "./http-server.ts";

describe("project CRUD with PostgreSQL", () => {
  const schema = `project_test_${randomUUID().replaceAll("-", "")}`;
  const originalLogLevel = logger.level;
  let admin: ReturnType<typeof createDatabase> | undefined;
  let database: ReturnType<typeof createDatabase>;
  let server: Awaited<ReturnType<typeof startHttpTestServer>>;

  beforeAll(async () => {
    const testUrl = process.env.TEST_DATABASE_URL;
    if (!testUrl) throw new Error("Set TEST_DATABASE_URL to a dedicated PostgreSQL test database.");

    logger.level = "silent";
    admin = createDatabase(testUrl);
    await admin.db.execute(sql`CREATE SCHEMA ${sql.identifier(schema)}`);

    const schemaUrl = new URL(testUrl);
    schemaUrl.searchParams.set("options", `-c search_path=${schema},public`);
    database = createDatabase(schemaUrl.href);
    await migrate(database.db, {
      migrationsFolder: fileURLToPath(new URL("../drizzle/", import.meta.url)),
      migrationsSchema: schema,
    });
    server = await startHttpTestServer(createApp(database.db));
  });

  afterAll(async () => {
    logger.level = originalLogLevel;
    try {
      await server?.close();
      await database?.pool.end();
      await admin?.db.execute(sql`DROP SCHEMA IF EXISTS ${sql.identifier(schema)} CASCADE`);
    } finally {
      await admin?.pool.end();
    }
  });

  function request(path: string, method = "GET", body?: string) {
    return fetch(`${server.baseUrl}/projects${path}`, {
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
