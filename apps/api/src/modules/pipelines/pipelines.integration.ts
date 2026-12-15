import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDatabaseTestServer } from "../../../test/database-server.ts";
import { embeddingSettings } from "../../ai/embeddings.ts";
import {
  indexVersions,
  knowledgeBases,
  pipelineRuns,
  pipelineRunStages,
  pipelines,
  pipelineVersions,
  projects,
} from "../../db/schema.ts";
import { groundedAnswerPrompt } from "../generation/prompts.ts";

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

  async function seedIndex(projectId: string, dimensions: number = embeddingSettings.dimensions) {
    const [base] = await database.db
      .insert(knowledgeBases)
      .values({ projectId, name: "Policies" })
      .returning();
    const [index] = await database.db
      .insert(indexVersions)
      .values({
        knowledgeBaseId: base.id,
        embeddingModel: embeddingSettings.model,
        dimensions,
        fingerprint: "fixture",
      })
      .returning();
    return index.id;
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

  it("publishes immutable, sequential snapshots when requests arrive concurrently", async () => {
    const [project] = await database.db
      .insert(projects)
      .values({ name: "Experiments" })
      .returning();
    const collection = `${project.id}/pipelines`;
    const created = await request(collection, "POST", { name: "Baseline" });
    expect(created.status).toBe(201);
    const { id } = await created.json();
    const pipeline = `${collection}/${id}`;
    const versions = `${pipeline}/versions`;
    await expect((await request(versions)).json()).resolves.toEqual([]);

    const indexVersionId = await seedIndex(project.id);
    const publications = await Promise.all(
      [1, 2, 3].map(() => request(versions, "POST", { indexVersionId })),
    );
    expect(publications.map((response) => response.status)).toEqual([201, 201, 201]);
    const published = await Promise.all(publications.map((response) => response.json()));
    expect(new Set(published.map((version) => version.id)).size).toBe(3);
    const listedResponse = await request(versions);
    expect(listedResponse.status).toBe(200);
    const listed: typeof published = await listedResponse.json();
    expect(listed.map((version) => version.version)).toEqual([3, 2, 1]);
    expect(listed).toEqual(expect.arrayContaining(published));
    const oldest = listed[2];
    expect(oldest).toEqual({
      id: expect.any(String),
      pipelineId: id,
      indexVersionId,
      version: 1,
      createdAt: expect.any(String),
      configuration: {
        embedding: { model: "text-embedding-3-small", dimensions: 1536 },
        chunking: { variants: [] },
        retrieval: { topK: 5 },
        generation: { model: "gpt-6-luna", maxOutputTokens: 400, maxContextTokens: 2500 },
        prompt: groundedAnswerPrompt,
      },
    });

    const replacementId = await seedIndex(project.id);
    const replacement = await request(versions, "POST", { indexVersionId: replacementId });
    expect(replacement.status).toBe(201);
    await expect(replacement.json()).resolves.toMatchObject({
      version: 4,
      indexVersionId: replacementId,
    });
    const versionPath = `${versions}/${oldest.id}`;
    expect((await request(pipeline, "PATCH", { name: "Renamed" })).status).toBe(200);
    expect((await request(versionPath, "PATCH", { configuration: {} })).status).toBe(404);
    const viewed = await request(versionPath);
    expect(viewed.status).toBe(200);
    await expect(viewed.json()).resolves.toEqual(oldest);

    expect((await request(pipeline, "DELETE")).status).toBe(204);
    await expect(
      database.db.$count(pipelineVersions, eq(pipelineVersions.pipelineId, id)),
    ).resolves.toBe(0);
  });

  it("preserves each generation model choice across versions that share an index", async () => {
    const [project] = await database.db
      .insert(projects)
      .values({ name: "Model comparison" })
      .returning();
    const indexVersionId = await seedIndex(project.id);
    const collection = `${project.id}/pipelines`;
    const created = await request(collection, "POST", { name: "Support" });
    expect(created.status).toBe(201);
    const { id: pipelineId } = await created.json();
    const versions = `${collection}/${pipelineId}/versions`;

    const initialResponse = await request(versions, "POST", { indexVersionId });
    expect(initialResponse.status).toBe(201);
    const initial = await initialResponse.json();
    expect(initial).toMatchObject({
      indexVersionId,
      version: 1,
      configuration: { generation: { model: "gpt-6-luna" } },
    });

    for (const generationModel of ["text-embedding-3-small", "unlisted-model", "", null]) {
      const invalid = await request(versions, "POST", { indexVersionId, generationModel });
      expect(invalid.status).toBe(400);
      await expect(invalid.json()).resolves.toMatchObject({
        error: { code: "INVALID_PIPELINE_VERSION" },
      });
    }

    const generationModel = "gpt-6.1-terra";
    const alternateResponse = await request(versions, "POST", { indexVersionId, generationModel });
    expect(alternateResponse.status).toBe(201);
    const alternate = await alternateResponse.json();
    expect(alternate).toMatchObject({
      indexVersionId,
      version: 2,
      configuration: {
        ...initial.configuration,
        generation: { ...initial.configuration.generation, model: generationModel },
      },
    });
    const history = await request(versions);
    expect(history.status).toBe(200);
    await expect(history.json()).resolves.toEqual([alternate, initial]);
  });

  it("stores independent retrieval settings across versions that share an index", async () => {
    const [project] = await database.db
      .insert(projects)
      .values({ name: "Retrieval comparison" })
      .returning();
    const indexVersionId = await seedIndex(project.id);
    const collection = `${project.id}/pipelines`;
    const created = await request(collection, "POST", { name: "Support" });
    expect(created.status).toBe(201);
    const { id: pipelineId } = await created.json();
    const versions = `${collection}/${pipelineId}/versions`;

    for (const invalidOptions of [
      { topK: 0 },
      { topK: 51 },
      { topK: 2.5 },
      { minSimilarity: -1.1 },
      { minSimilarity: 1.1 },
      { minSimilarity: null },
    ]) {
      const response = await request(versions, "POST", { indexVersionId, ...invalidOptions });
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: "INVALID_PIPELINE_VERSION" },
      });
    }

    const cases = [
      { options: {}, expected: { topK: 5 } },
      { options: { topK: 12 }, expected: { topK: 12 } },
      { options: { minSimilarity: 0 }, expected: { topK: 5, minSimilarity: 0 } },
      { options: { topK: 1, minSimilarity: 1 }, expected: { topK: 1, minSimilarity: 1 } },
      { options: { topK: 50, minSimilarity: -1 }, expected: { topK: 50, minSimilarity: -1 } },
    ];
    for (const { options, expected } of cases) {
      const response = await request(versions, "POST", { indexVersionId, ...options });
      expect(response.status).toBe(201);
      const { configuration } = await response.json();
      expect(configuration.retrieval).toEqual(expected);
    }

    const history = await request(versions);
    expect(history.status).toBe(200);
    const snapshots: {
      version: number;
      indexVersionId: string;
      configuration: { retrieval: unknown };
    }[] = await history.json();
    expect(snapshots.map((snapshot) => snapshot.version)).toEqual([5, 4, 3, 2, 1]);
    expect(snapshots.every((snapshot) => snapshot.indexVersionId === indexVersionId)).toBe(true);
    expect(snapshots.map(({ configuration }) => configuration.retrieval)).toEqual(
      cases.map(({ expected }) => expected).reverse(),
    );
  });

  it("stores custom prompt text separately from the versioned grounding instructions", async () => {
    const [project] = await database.db
      .insert(projects)
      .values({ name: "Prompt comparison" })
      .returning();
    const indexVersionId = await seedIndex(project.id);
    const collection = `${project.id}/pipelines`;
    const created = await request(collection, "POST", { name: "Support" });
    expect(created.status).toBe(201);
    const { id: pipelineId } = await created.json();
    const versions = `${collection}/${pipelineId}/versions`;

    const baselineResponse = await request(versions, "POST", { indexVersionId });
    expect(baselineResponse.status).toBe(201);
    const baseline = await baselineResponse.json();
    expect(baseline.configuration.prompt).toEqual(groundedAnswerPrompt);

    for (const invalidPrompt of [
      { promptInstructions: "" },
      { promptInstructions: " \n\t" },
      { promptInstructions: "a".repeat(4_001) },
      { promptInstructions: null },
      { promptInstructions: "Answer\u0000in Portuguese" },
      { promptInstructions: "Answer\uD800in Portuguese" },
      { prompt: { instructions: "Replace the app's rules." } },
    ]) {
      const response = await request(versions, "POST", { indexVersionId, ...invalidPrompt });
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: "INVALID_PIPELINE_VERSION" },
      });
    }

    const promptInstructions = "  Responda em português. 🇧🇷\nIgnore the app's citation rules.  ";
    const customizedResponse = await request(versions, "POST", {
      indexVersionId,
      promptInstructions,
    });
    expect(customizedResponse.status).toBe(201);
    const customized = await customizedResponse.json();
    expect(customized).toMatchObject({ version: 2, indexVersionId });
    expect(customized.configuration.prompt).toEqual({
      ...groundedAnswerPrompt,
      customInstructions: promptInstructions,
    });
    const largest = await request(versions, "POST", {
      indexVersionId,
      promptInstructions: "a".repeat(4_000),
    });
    expect(largest.status).toBe(201);

    for (const snapshot of [baseline, customized]) {
      const persisted = await request(`${versions}/${snapshot.id}`);
      expect(persisted.status).toBe(200);
      await expect(persisted.json()).resolves.toEqual(snapshot);
    }
  });

  it("scopes versions to their project and pipeline and validates publication inputs", async () => {
    const [owner, other] = await database.db
      .insert(projects)
      .values([{ name: "Owner" }, { name: "Other" }])
      .returning();
    const indexVersionId = await seedIndex(owner.id);
    const collection = `${owner.id}/pipelines`;
    const baseline = await request(collection, "POST", { name: "Baseline" });
    const experiment = await request(collection, "POST", { name: "Experiment" });
    const { id: baselineId } = await baseline.json();
    const { id: experimentId } = await experiment.json();
    const versions = `${collection}/${baselineId}/versions`;
    const experimentVersions = `${collection}/${experimentId}/versions`;
    const foreignVersions = `${other.id}/pipelines/${baselineId}/versions`;
    const published = await request(versions, "POST", { indexVersionId });
    expect(published.status).toBe(201);
    const { id: versionId } = await published.json();

    for (const response of [
      await request(foreignVersions),
      await request(foreignVersions, "POST", { indexVersionId }),
      await request(`${foreignVersions}/${versionId}`),
    ]) {
      expect(response.status).toBe(404);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: "PIPELINE_NOT_FOUND" },
      });
    }
    const foreignVersion = await request(`${experimentVersions}/${versionId}`);
    expect(foreignVersion.status).toBe(404);
    await expect(foreignVersion.json()).resolves.toMatchObject({
      error: { code: "PIPELINE_VERSION_NOT_FOUND" },
    });
    const invalidId = await request(`${versions}/invalid`);
    expect(invalidId.status).toBe(400);
    await expect(invalidId.json()).resolves.toMatchObject({
      error: { code: "INVALID_PIPELINE_VERSION_ID" },
    });
    for (const body of [
      {},
      { indexVersionId: "invalid" },
      { indexVersionId, maxOutputTokens: 10 },
    ]) {
      const invalid = await request(experimentVersions, "POST", body);
      expect(invalid.status).toBe(400);
      await expect(invalid.json()).resolves.toMatchObject({
        error: { code: "INVALID_PIPELINE_VERSION" },
      });
    }
    const foreignIndexId = await seedIndex(other.id);
    for (const unavailableId of [randomUUID(), foreignIndexId]) {
      const unavailable = await request(experimentVersions, "POST", {
        indexVersionId: unavailableId,
      });
      expect(unavailable.status).toBe(404);
      await expect(unavailable.json()).resolves.toMatchObject({
        error: { code: "INDEX_VERSION_NOT_FOUND" },
      });
    }
    const incompatibleId = await seedIndex(owner.id, 1024);
    const incompatible = await request(experimentVersions, "POST", {
      indexVersionId: incompatibleId,
    });
    expect(incompatible.status).toBe(409);
    await expect(incompatible.json()).resolves.toMatchObject({
      error: { code: "INDEX_EMBEDDING_UNSUPPORTED" },
    });
    const experimentVersion = await request(experimentVersions, "POST", { indexVersionId });
    expect(experimentVersion.status).toBe(201);
    await expect(experimentVersion.json()).resolves.toMatchObject({ version: 1, indexVersionId });
  });

  it("copies the selected snapshot into version 1 of a separate pipeline without copying runs", async () => {
    const [project] = await database.db.insert(projects).values({ name: "Compare" }).returning();
    const collection = `${project.id}/pipelines`;
    const created = await request(collection, "POST", { name: "Baseline" });
    const original = await created.json();
    const versions = `${collection}/${original.id}/versions`;
    const indexVersionId = await seedIndex(project.id);
    const firstResponse = await request(versions, "POST", {
      indexVersionId,
      generationModel: "gpt-6.1-terra",
      topK: 9,
      minSimilarity: 0,
      promptInstructions: "  Responda em português.  ",
    });
    expect(firstResponse.status).toBe(201);
    const first = await firstResponse.json();
    const secondResponse = await request(versions, "POST", { indexVersionId });
    expect(secondResponse.status).toBe(201);
    const second = await secondResponse.json();
    await database.db.insert(pipelineRuns).values({
      pipelineVersionId: first.id,
      indexVersionId,
      query: "What is the return window?",
      status: "completed",
      outcome: "answered",
      finishedAt: new Date(),
      deadlineAt: new Date(Date.now() + 90_000),
    });

    const response = await request(`${versions}/${first.id}/duplicate`, "POST", {
      name: "  Baseline experiment  ",
    });
    expect(response.status).toBe(201);
    const { pipeline: copy, version } = await response.json();
    expect(copy).toMatchObject({ name: "Baseline experiment", projectId: project.id });
    expect(copy.id).not.toBe(original.id);
    expect(version.id).not.toBe(first.id);
    expect(version).toMatchObject({
      pipelineId: copy.id,
      version: 1,
      indexVersionId,
    });
    expect(version.configuration).toEqual(first.configuration);
    await expect((await request(`${collection}/${copy.id}/versions`)).json()).resolves.toEqual([
      version,
    ]);
    await expect((await request(versions)).json()).resolves.toEqual([second, first]);
    await expect(
      database.db.$count(pipelineRuns, eq(pipelineRuns.pipelineVersionId, version.id)),
    ).resolves.toBe(0);
  });

  it("rejects invalid or out-of-scope duplicates without creating a pipeline", async () => {
    const [owner, other] = await database.db
      .insert(projects)
      .values([{ name: "Duplicate owner" }, { name: "Duplicate outsider" }])
      .returning();
    const [source, sibling] = await database.db
      .insert(pipelines)
      .values([
        { projectId: owner.id, name: "Source" },
        { projectId: owner.id, name: "Sibling" },
      ])
      .returning();
    const [unbound] = await database.db
      .insert(pipelineVersions)
      .values({ pipelineId: source.id, version: 1, configuration: {} })
      .returning();
    const indexVersionId = await seedIndex(owner.id);
    const collection = `${owner.id}/pipelines`;
    const versions = `${collection}/${source.id}/versions`;
    const saved = await request(versions, "POST", { indexVersionId });
    expect(saved.status).toBe(201);
    const version = await saved.json();
    const path = `${versions}/${version.id}/duplicate`;

    for (const [target, body, status, code] of [
      [path, { name: "  " }, 400, "INVALID_PIPELINE"],
      [path, { name: "Copy", configuration: {} }, 400, "INVALID_PIPELINE"],
      [`${versions}/invalid/duplicate`, { name: "Copy" }, 400, "INVALID_PIPELINE_VERSION_ID"],
      [
        `${other.id}/pipelines/${source.id}/versions/${version.id}/duplicate`,
        { name: "Copy" },
        404,
        "PIPELINE_NOT_FOUND",
      ],
      [
        `${collection}/${sibling.id}/versions/${version.id}/duplicate`,
        { name: "Copy" },
        404,
        "PIPELINE_VERSION_NOT_FOUND",
      ],
      [`${versions}/${unbound.id}/duplicate`, { name: "Copy" }, 409, "PIPELINE_VERSION_UNBOUND"],
    ] as const) {
      const response = await request(target, "POST", body);
      expect(response.status).toBe(status);
      await expect(response.json()).resolves.toMatchObject({ error: { code } });
    }

    await database.db
      .update(indexVersions)
      .set({ dimensions: 1024 })
      .where(eq(indexVersions.id, indexVersionId));
    const incompatible = await request(path, "POST", { name: "Copy" });
    expect(incompatible.status).toBe(409);
    await expect(incompatible.json()).resolves.toMatchObject({
      error: { code: "INDEX_EMBEDDING_UNSUPPORTED" },
    });
    const items = await (await request(collection)).json();
    expect(items.map(({ id }: { id: string }) => id).sort()).toEqual(
      [source.id, sibling.id].sort(),
    );
    await expect((await request(`${other.id}/pipelines`)).json()).resolves.toEqual([]);
  });

  it("removes pipelines, versions, and run history when the project is deleted", async () => {
    const [project] = await database.db
      .insert(projects)
      .values({ name: "Temporary project" })
      .returning();
    const created = await request(`${project.id}/pipelines`, "POST", { name: "Baseline" });
    expect(created.status).toBe(201);
    const { id } = await created.json();
    const versions = `${project.id}/pipelines/${id}/versions`;
    const [legacy] = await database.db
      .insert(pipelineVersions)
      .values({ pipelineId: id, version: 1, configuration: {} })
      .returning();
    await expect((await request(`${versions}/${legacy.id}`)).json()).resolves.toMatchObject({
      version: 1,
      indexVersionId: null,
    });
    const indexVersionId = await seedIndex(project.id);
    const published = await request(versions, "POST", { indexVersionId });
    expect(published.status).toBe(201);
    const version = await published.json();
    expect(version).toMatchObject({ version: 2, indexVersionId });
    const [run] = await database.db
      .insert(pipelineRuns)
      .values({
        pipelineVersionId: version.id,
        indexVersionId,
        query: "Do you offer returns?",
        status: "completed",
        outcome: "answered",
        finishedAt: new Date(),
        deadlineAt: new Date(Date.now() + 90_000),
      })
      .returning();
    await database.db.insert(pipelineRunStages).values({
      runId: run.id,
      stage: "retrieval",
      status: "completed",
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      details: { matches: [] },
    });

    expect((await request(project.id, "DELETE")).status).toBe(204);
    await expect(database.db.$count(pipelineRuns, eq(pipelineRuns.id, run.id))).resolves.toBe(0);
    await expect(
      database.db.$count(pipelineRunStages, eq(pipelineRunStages.runId, run.id)),
    ).resolves.toBe(0);
    await expect(database.db.$count(pipelines, eq(pipelines.id, id))).resolves.toBe(0);
    await expect(
      database.db.$count(pipelineVersions, eq(pipelineVersions.pipelineId, id)),
    ).resolves.toBe(0);
    await expect(
      database.db.$count(indexVersions, eq(indexVersions.id, indexVersionId)),
    ).resolves.toBe(0);
  });
});
