import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDatabaseTestServer } from "../../../test/database-server.ts";
import {
  documents,
  documentVersions,
  evaluationDatasets,
  evaluationDatasetVersions,
  experiments,
  knowledgeBases,
  projects,
} from "../../db/schema.ts";

describe("experiment dataset version selection", () => {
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

  async function createFixture(name: string) {
    const { db } = database;
    const [project] = await db.insert(projects).values({ name }).returning();
    const [experiment] = await db
      .insert(experiments)
      .values({ projectId: project.id, name: "Comparison" })
      .returning();
    const [dataset] = await db
      .insert(evaluationDatasets)
      .values({ projectId: project.id, name: "Support cases" })
      .returning();
    const path = `${project.id}/experiments/${experiment.id}`;
    const selectionPath = path + "/dataset-version";
    const datasetPath = `${project.id}/evaluation-datasets/${dataset.id}`;
    const publish = async (cases: object[] = [{ question: "What is the return window?" }]) => {
      const response = await request(datasetPath + "/versions", "POST", { cases });
      expect(response.status).toBe(201);
      const version: typeof evaluationDatasetVersions.$inferSelect = await response.json();
      return version;
    };
    return { project, experiment, dataset, path, selectionPath, datasetPath, publish };
  }

  it("selects an exact version and allows reuse and replacement while configuring", async () => {
    const { project, dataset, path, selectionPath, publish } = await createFixture("Selection");
    const [otherExperiment] = await database.db
      .insert(experiments)
      .values({ projectId: project.id, name: "Second comparison" })
      .returning();
    const otherPath = `${project.id}/experiments/${otherExperiment.id}/dataset-version`;
    const first = await publish();
    const empty = await request(selectionPath);
    expect(empty.status).toBe(200);
    expect(await empty.json()).toBeNull();
    const selected = await request(selectionPath, "PUT", { datasetVersionId: first.id });
    expect(selected.status).toBe(200);
    const selection = await selected.json();
    expect(selection).toEqual({
      datasetVersionId: first.id,
      datasetId: dataset.id,
      datasetName: dataset.name,
      version: 1,
      createdAt: first.createdAt,
    });
    expect(await (await request(path)).json()).toMatchObject({
      datasetVersionId: first.id,
      datasetVersionLockedAt: null,
    });
    expect(await (await request(selectionPath)).json()).toEqual(selection);
    const shared = await request(otherPath, "PUT", { datasetVersionId: first.id });
    expect(shared.status).toBe(200);
    expect(await shared.json()).toEqual(selection);

    const second = await publish([{ question: "What is the warranty?" }]);
    expect(await (await request(selectionPath)).json()).toEqual(selection);
    const changed = await request(selectionPath, "PUT", { datasetVersionId: second.id });
    expect(changed.status).toBe(200);
    expect(await changed.json()).toMatchObject({ datasetVersionId: second.id, version: 2 });
    expect(await (await request(otherPath)).json()).toEqual(selection);
    const cleared = await request(selectionPath, "PUT", { datasetVersionId: null });
    expect(cleared.status).toBe(200);
    expect(await cleared.json()).toBeNull();
    expect(await (await request(path)).json()).toMatchObject({ datasetVersionId: null });
    expect(await (await request(otherPath)).json()).toEqual(selection);
  });

  it("rejects invalid, foreign, empty, and oversized versions without changing the selection", async () => {
    const { experiment, selectionPath, publish } = await createFixture("Validation");
    const foreign = await createFixture("Foreign project");
    const valid = await publish();
    const missingCases = await publish([]);
    const oversized = await publish(
      Array.from({ length: 51 }, (_, index) => ({ question: `Question ${index}` })),
    );
    const foreignVersion = await foreign.publish();
    const selected = await request(selectionPath, "PUT", { datasetVersionId: valid.id });
    expect(selected.status).toBe(200);
    const saved = await selected.json();
    for (const body of [
      {},
      { datasetVersionId: "invalid" },
      { datasetVersionId: 1 },
      { datasetVersionId: [valid.id] },
      { datasetVersionId: valid.id, datasetVersionLockedAt: "2026-12-20" },
    ]) {
      const response = await request(selectionPath, "PUT", body);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "INVALID_EXPERIMENT_DATASET_VERSION" },
      });
    }
    for (const [id, status, code] of [
      [randomUUID(), 404, "EVALUATION_DATASET_VERSION_NOT_FOUND"],
      [foreignVersion.id, 404, "EVALUATION_DATASET_VERSION_NOT_FOUND"],
      [missingCases.id, 400, "INVALID_EVALUATION_BATCH_SIZE"],
      [oversized.id, 400, "INVALID_EVALUATION_BATCH_SIZE"],
    ] as const) {
      const response = await request(selectionPath, "PUT", { datasetVersionId: id });
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({ error: { code } });
    }
    const foreignPath = `${foreign.project.id}/experiments/${experiment.id}/dataset-version`;
    for (const response of [
      await request(foreignPath),
      await request(foreignPath, "PUT", { datasetVersionId: foreignVersion.id }),
    ]) {
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ error: { code: "EXPERIMENT_NOT_FOUND" } });
    }
    expect(await (await request(selectionPath)).json()).toEqual(saved);
  });

  it("keeps the dataset selection after the execution lock is set", async () => {
    const { experiment, path, selectionPath, datasetPath, publish } =
      await createFixture("Locked dataset");
    const first = await publish();
    const second = await publish();
    expect((await request(selectionPath, "PUT", { datasetVersionId: first.id })).status).toBe(200);
    // The execution task will persist this lock when admitting the first run.
    const lockedAt = new Date();
    await database.db
      .update(experiments)
      .set({ datasetVersionLockedAt: lockedAt })
      .where(eq(experiments.id, experiment.id));
    for (const id of [null, second.id]) {
      const response = await request(selectionPath, "PUT", { datasetVersionId: id });
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        error: { code: "EXPERIMENT_DATASET_VERSION_LOCKED" },
      });
    }
    const repeated = await request(selectionPath, "PUT", {
      datasetVersionId: first.id.toUpperCase(),
    });
    expect(repeated.status).toBe(200);
    expect(await repeated.json()).toMatchObject({ datasetVersionId: first.id });
    const renamed = await request(path, "PATCH", { name: "Renamed comparison" });
    expect(renamed.status).toBe(200);
    expect(await renamed.json()).toMatchObject({
      datasetVersionId: first.id,
      datasetVersionLockedAt: lockedAt.toISOString(),
    });
    await expect(
      database.db
        .update(experiments)
        .set({ datasetVersionId: null })
        .where(eq(experiments.id, experiment.id)),
    ).rejects.toThrow();
    const blocked = await request(datasetPath, "DELETE");
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toMatchObject({ error: { code: "EXPERIMENT_DATASET_IN_USE" } });
    expect((await request(path, "DELETE")).status).toBe(204);
    expect((await request(datasetPath, "DELETE")).status).toBe(204);
  });

  it("rejects dataset versions with deleted labeled sources", async () => {
    const { project, selectionPath, publish } = await createFixture("Dataset sources");
    const [base] = await database.db
      .insert(knowledgeBases)
      .values({ projectId: project.id, name: "Policies" })
      .returning();
    const [document] = await database.db
      .insert(documents)
      .values({ knowledgeBaseId: base.id })
      .returning();
    const [source] = await database.db
      .insert(documentVersions)
      .values({
        documentId: document.id,
        version: 1,
        filename: "policy.txt",
        mediaType: "text/plain",
        sizeBytes: 10,
        storageKey: randomUUID(),
        contentHash: "fixture",
      })
      .returning();
    const version = await publish([
      { question: "What is the return window?", expectedRelevantSourceIds: [source.id] },
    ]);
    const selected = await request(selectionPath, "PUT", { datasetVersionId: version.id });
    expect(selected.status).toBe(200);
    const saved = await selected.json();
    await database.db
      .update(documentVersions)
      .set({ deletedAt: new Date() })
      .where(eq(documentVersions.id, source.id));
    const unavailable = await request(selectionPath, "PUT", { datasetVersionId: version.id });
    expect(unavailable.status).toBe(409);
    expect(await unavailable.json()).toMatchObject({
      error: { code: "EVALUATION_SOURCES_UNAVAILABLE" },
    });
    expect(await (await request(selectionPath)).json()).toEqual(saved);
  });

  it("protects a draft selection from dataset deletion until cleared", async () => {
    const { selectionPath, datasetPath, publish } = await createFixture("Draft lifecycle");
    const version = await publish();
    expect((await request(selectionPath, "PUT", { datasetVersionId: version.id })).status).toBe(
      200,
    );
    expect((await request(datasetPath, "DELETE")).status).toBe(409);
    expect(
      await database.db.$count(
        evaluationDatasetVersions,
        eq(evaluationDatasetVersions.id, version.id),
      ),
    ).toBe(1);
    expect((await request(selectionPath, "PUT", { datasetVersionId: null })).status).toBe(200);
    expect((await request(datasetPath, "DELETE")).status).toBe(204);
  });

  it("permits project deletion with a locked dataset selection", async () => {
    const { project, experiment, selectionPath, publish } = await createFixture("Project cleanup");
    const version = await publish();
    expect((await request(selectionPath, "PUT", { datasetVersionId: version.id })).status).toBe(
      200,
    );
    await database.db
      .update(experiments)
      .set({ datasetVersionLockedAt: new Date() })
      .where(eq(experiments.id, experiment.id));
    expect((await request(project.id, "DELETE")).status).toBe(204);
    expect(await database.db.$count(experiments, eq(experiments.id, experiment.id))).toBe(0);
    expect(
      await database.db.$count(
        evaluationDatasetVersions,
        eq(evaluationDatasetVersions.id, version.id),
      ),
    ).toBe(0);
  });
});
