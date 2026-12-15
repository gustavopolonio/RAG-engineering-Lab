import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDatabaseTestServer } from "../../../test/database-server.ts";
import { evaluationDatasets, projects } from "../../db/schema.ts";

describe("evaluation dataset management", () => {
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

  it("creates, lists, views, renames, and deletes a dataset in its project", async () => {
    const [project, other] = await database.db
      .insert(projects)
      .values([{ name: "Store support" }, { name: "Other project" }])
      .returning();
    const collection = `${project.id}/evaluation-datasets`;
    const empty = await request(collection);
    expect(empty.status).toBe(200);
    await expect(empty.json()).resolves.toEqual([]);

    const created = await request(collection, "POST", { name: "  Returns evaluation  " });
    expect(created.status).toBe(201);
    const dataset = await created.json();
    expect(dataset).toEqual({
      id: expect.any(String),
      projectId: project.id,
      name: "Returns evaluation",
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
    });
    await expect((await request(collection)).json()).resolves.toEqual([dataset]);
    await expect((await request(`${other.id}/evaluation-datasets`)).json()).resolves.toEqual([]);

    const foreignItem = `${other.id}/evaluation-datasets/${dataset.id}`;
    for (const response of [
      await request(foreignItem),
      await request(foreignItem, "PATCH", { name: "Foreign update" }),
      await request(foreignItem, "DELETE"),
    ]) {
      expect(response.status).toBe(404);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: "EVALUATION_DATASET_NOT_FOUND" },
      });
    }

    const item = `${collection}/${dataset.id}`;
    const viewed = await request(item);
    expect(viewed.status).toBe(200);
    await expect(viewed.json()).resolves.toEqual(dataset);

    await database.db
      .update(evaluationDatasets)
      .set({ updatedAt: new Date(0) })
      .where(eq(evaluationDatasets.id, dataset.id));
    const renamed = await request(item, "PATCH", { name: "  Returns and refunds  " });
    expect(renamed.status).toBe(200);
    const updated = await renamed.json();
    expect(updated).toEqual({
      ...dataset,
      name: "Returns and refunds",
      updatedAt: expect.any(String),
    });
    expect(Date.parse(updated.updatedAt)).toBeGreaterThan(0);

    const deleted = await request(item, "DELETE");
    expect(deleted.status).toBe(204);
    await expect(deleted.text()).resolves.toBe("");
    expect((await request(item)).status).toBe(404);
    await expect((await request(collection)).json()).resolves.toEqual([]);
  });

  it("validates names and IDs and rejects creation under a missing project", async () => {
    const [project] = await database.db.insert(projects).values({ name: "Validation" }).returning();
    const collection = `${project.id}/evaluation-datasets`;
    const missing = `${randomUUID()}/evaluation-datasets`;
    const missingItem = `${collection}/${randomUUID()}`;
    for (const [response, status, code] of [
      [await request(missing), 404, "PROJECT_NOT_FOUND"],
      [await request(missing, "POST", { name: "Returns" }), 404, "PROJECT_NOT_FOUND"],
      [await request("invalid/evaluation-datasets"), 400, "INVALID_PROJECT_ID"],
      [await request(`${collection}/invalid`), 400, "INVALID_EVALUATION_DATASET_ID"],
      [await request(collection, "POST", { name: "  " }), 400, "INVALID_EVALUATION_DATASET"],
      [
        await request(collection, "POST", { name: "Returns", projectId: randomUUID() }),
        400,
        "INVALID_EVALUATION_DATASET",
      ],
      [
        await request(missingItem, "PATCH", { name: "Returns\u0000" }),
        400,
        "INVALID_EVALUATION_DATASET",
      ],
    ] as const) {
      expect(response.status).toBe(status);
      await expect(response.json()).resolves.toMatchObject({ error: { code } });
    }
    await expect((await request(collection)).json()).resolves.toEqual([]);
  });

  it("removes a project's datasets when the project is deleted", async () => {
    const [project, other] = await database.db
      .insert(projects)
      .values([{ name: "Temporary" }, { name: "Keep" }])
      .returning();
    const [affected, unaffected] = await database.db
      .insert(evaluationDatasets)
      .values([
        { projectId: project.id, name: "Temporary dataset" },
        { projectId: other.id, name: "Dataset to keep" },
      ])
      .returning();

    expect((await request(project.id, "DELETE")).status).toBe(204);
    await expect(
      database.db.$count(evaluationDatasets, eq(evaluationDatasets.id, affected.id)),
    ).resolves.toBe(0);
    expect((await request(`${other.id}/evaluation-datasets/${unaffected.id}`)).status).toBe(200);
  });
});
