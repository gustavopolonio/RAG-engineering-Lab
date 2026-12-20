import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDatabaseTestServer } from "../../../test/database-server.ts";
import { embeddingSettings } from "../../ai/embeddings.ts";
import {
  documentIngestionRuns,
  documents,
  documentVersions,
  experimentPipelineVersions,
  experiments,
  indexVersionMembers,
  indexVersions,
  knowledgeBases,
  pipelines,
  pipelineVersions,
  projects,
} from "../../db/schema.ts";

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

  async function createExperiment(projectId: string, name: string) {
    const [experiment] = await database.db
      .insert(experiments)
      .values({ projectId, name })
      .returning();
    return experiment.id;
  }

  async function createPipeline(projectId: string, name: string) {
    const [pipeline] = await database.db.insert(pipelines).values({ projectId, name }).returning();
    const [base] = await database.db
      .insert(knowledgeBases)
      .values({ projectId, name: "Policies" })
      .returning();
    const [index] = await database.db
      .insert(indexVersions)
      .values({
        knowledgeBaseId: base.id,
        embeddingModel: embeddingSettings.model,
        dimensions: embeddingSettings.dimensions,
        fingerprint: "fixture",
      })
      .returning();
    const publish = async (topK: number) => {
      const response = await request(`${projectId}/pipelines/${pipeline.id}/versions`, "POST", {
        indexVersionId: index.id,
        topK,
      });
      expect(response.status).toBe(201);
      const version: typeof pipelineVersions.$inferSelect = await response.json();
      return version;
    };
    return { pipeline, index, publish };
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
      datasetVersionId: null,
      datasetVersionLockedAt: null,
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

  it("selects multiple exact versions and reuses a version across experiments", async () => {
    const projectId = await createProject("Pipeline comparison");
    const firstId = await createExperiment(projectId, "Top K");
    const secondId = await createExperiment(projectId, "Embedding settings");
    const baseline = await createPipeline(projectId, "Baseline");
    const candidate = await createPipeline(projectId, "Candidate");
    const first = await baseline.publish(3);
    const second = await baseline.publish(10);
    const other = await candidate.publish(5);
    const path = `${projectId}/experiments/${firstId}/pipeline-versions`;
    const secondPath = `${projectId}/experiments/${secondId}/pipeline-versions`;
    const initial = await request(path);
    expect(initial.status).toBe(200);
    expect(await initial.json()).toEqual([]);

    const selected = await request(path, "PUT", {
      pipelineVersionIds: [other.id, second.id, first.id],
    });
    expect(selected.status).toBe(200);
    const versions = await selected.json();
    expect(versions).toHaveLength(3);
    expect(versions).toEqual(
      expect.arrayContaining([
        {
          pipelineVersionId: first.id,
          pipelineId: baseline.pipeline.id,
          pipelineName: baseline.pipeline.name,
          version: 1,
          indexVersionId: baseline.index.id,
          configuration: first.configuration,
        },
        {
          pipelineVersionId: second.id,
          pipelineId: baseline.pipeline.id,
          pipelineName: baseline.pipeline.name,
          version: 2,
          indexVersionId: baseline.index.id,
          configuration: second.configuration,
        },
        expect.objectContaining({
          pipelineVersionId: other.id,
          pipelineId: candidate.pipeline.id,
          indexVersionId: candidate.index.id,
        }),
      ]),
    );
    expect(await (await request(path)).json()).toEqual(versions);
    const repeated = await request(path, "PUT", {
      pipelineVersionIds: [first.id, second.id, other.id],
    });
    expect(repeated.status).toBe(200);
    expect(await repeated.json()).toEqual(versions);

    const shared = await request(secondPath, "PUT", { pipelineVersionIds: [first.id] });
    expect(shared.status).toBe(200);
    expect(
      await database.db.$count(
        experimentPipelineVersions,
        eq(experimentPipelineVersions.pipelineVersionId, first.id),
      ),
    ).toBe(2);

    const replacement = await request(path, "PUT", { pipelineVersionIds: [second.id] });
    expect(replacement.status).toBe(200);
    expect(await replacement.json()).toEqual([
      expect.objectContaining({ pipelineVersionId: second.id, version: 2 }),
    ]);
    // New publications do not change which immutable snapshot was selected.
    await baseline.publish(20);
    expect(await (await request(path)).json()).toEqual([
      expect.objectContaining({ pipelineVersionId: second.id, version: 2 }),
    ]);
    const cleared = await request(path, "PUT", { pipelineVersionIds: [] });
    expect(cleared.status).toBe(200);
    expect(await cleared.json()).toEqual([]);
    expect(await (await request(secondPath)).json()).toEqual([
      expect.objectContaining({ pipelineVersionId: first.id }),
    ]);
  });

  it("rejects invalid, foreign, unbound, and unsupported versions atomically", async () => {
    const projectId = await createProject("Selection validation");
    const otherId = await createProject("Foreign pipeline");
    const experimentId = await createExperiment(projectId, "Comparison");
    const baseline = await createPipeline(projectId, "Baseline");
    const foreign = await createPipeline(otherId, "Foreign");
    const candidate = await createPipeline(projectId, "Unsupported index");
    const valid = await baseline.publish(5);
    const foreignVersion = await foreign.publish(5);
    const unsupported = await candidate.publish(5);
    await database.db
      .update(indexVersions)
      .set({ dimensions: 1024 })
      .where(eq(indexVersions.id, candidate.index.id));
    const [legacy, invalid] = await database.db
      .insert(pipelineVersions)
      .values([
        { pipelineId: baseline.pipeline.id, version: 2, configuration: {} },
        {
          pipelineId: baseline.pipeline.id,
          version: 3,
          indexVersionId: baseline.index.id,
          configuration: {},
        },
      ])
      .returning();
    const path = `${projectId}/experiments/${experimentId}/pipeline-versions`;
    const initialized = await request(path, "PUT", { pipelineVersionIds: [valid.id] });
    expect(initialized.status).toBe(200);
    const saved = await initialized.json();
    const invalidBodies = [
      {},
      { pipelineVersionIds: null },
      { pipelineVersionIds: valid.id },
      { pipelineVersionIds: ["invalid"] },
      { pipelineVersionIds: [valid.id, valid.id.toUpperCase()] },
      { pipelineVersionIds: [], projectId },
    ];
    for (const body of invalidBodies) {
      const response = await request(path, "PUT", body);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "INVALID_EXPERIMENT_PIPELINE_VERSIONS" },
      });
    }
    for (const [id, status, code] of [
      [randomUUID(), 404, "PIPELINE_VERSION_NOT_FOUND"],
      [foreignVersion.id, 404, "PIPELINE_VERSION_NOT_FOUND"],
      [legacy.id, 409, "PIPELINE_VERSION_UNBOUND"],
      [invalid.id, 409, "PIPELINE_VERSION_CONFIGURATION_INVALID"],
      [unsupported.id, 409, "INDEX_EMBEDDING_UNSUPPORTED"],
    ] as const) {
      const response = await request(path, "PUT", { pipelineVersionIds: [valid.id, id] });
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({ error: { code } });
    }
    const foreignPath = `${otherId}/experiments/${experimentId}/pipeline-versions`;
    for (const response of [
      await request(foreignPath),
      await request(foreignPath, "PUT", { pipelineVersionIds: [foreignVersion.id] }),
    ]) {
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ error: { code: "EXPERIMENT_NOT_FOUND" } });
    }
    expect(await (await request(path)).json()).toEqual(saved);
  });

  it("retains selections whose source is deleted and rejects choosing an unavailable index", async () => {
    const projectId = await createProject("Source availability");
    const experimentId = await createExperiment(projectId, "Comparison");
    const { index, publish } = await createPipeline(projectId, "Baseline");
    const version = await publish(5);
    const [document] = await database.db
      .insert(documents)
      .values({ knowledgeBaseId: index.knowledgeBaseId })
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
    const [run] = await database.db
      .insert(documentIngestionRuns)
      .values({
        documentVersionId: source.id,
        processingVersion: "fixture",
        embeddingModel: embeddingSettings.model,
        sizeTokens: 400,
        overlapTokens: 80,
        status: "ready",
        stage: "complete",
        chunkCount: 1,
        reused: false,
        deadlineAt: new Date(Date.now() + 60_000),
        finishedAt: new Date(),
      })
      .returning();
    await database.db
      .insert(indexVersionMembers)
      .values({ indexVersionId: index.id, ingestionRunId: run.id });
    const path = `${projectId}/experiments/${experimentId}/pipeline-versions`;
    const selected = await request(path, "PUT", { pipelineVersionIds: [version.id] });
    expect(selected.status).toBe(200);
    const saved = await selected.json();
    await database.db
      .update(documentVersions)
      .set({ deletedAt: new Date() })
      .where(eq(documentVersions.id, source.id));
    const unavailable = await request(path, "PUT", { pipelineVersionIds: [version.id] });
    expect(unavailable.status).toBe(409);
    expect(await unavailable.json()).toMatchObject({
      error: { code: "INDEX_VERSION_UNAVAILABLE" },
    });
    expect(await (await request(path)).json()).toEqual(saved);
  });

  it("serializes concurrent selection replacements", async () => {
    const projectId = await createProject("Concurrent selection");
    const experimentId = await createExperiment(projectId, "Comparison");
    const { publish } = await createPipeline(projectId, "Baseline");
    const first = await publish(3);
    const second = await publish(5);
    const third = await publish(10);
    const path = `${projectId}/experiments/${experimentId}/pipeline-versions`;
    const responses = await Promise.all([
      request(path, "PUT", { pipelineVersionIds: [first.id, second.id] }),
      request(path, "PUT", { pipelineVersionIds: [third.id] }),
    ]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    const firstSelection = await responses[0].json();
    const secondSelection = await responses[1].json();
    expect(
      firstSelection.map((version: { pipelineVersionId: string }) => version.pipelineVersionId),
    ).toEqual([first.id, second.id]);
    expect(secondSelection).toEqual([expect.objectContaining({ pipelineVersionId: third.id })]);
    const persisted = await (await request(path)).json();
    expect([firstSelection, secondSelection]).toContainEqual(persisted);
  });

  it("cleans up associations on experiment, pipeline, and project deletion", async () => {
    const projectId = await createProject("Selection cleanup");
    const firstId = await createExperiment(projectId, "Comparison");
    const secondId = await createExperiment(projectId, "Another comparison");
    const firstPipeline = await createPipeline(projectId, "Baseline");
    const secondPipeline = await createPipeline(projectId, "Candidate");
    const first = await firstPipeline.publish(3);
    const second = await secondPipeline.publish(5);
    const firstPath = `${projectId}/experiments/${firstId}`;
    const secondPath = `${projectId}/experiments/${secondId}`;
    expect(
      (await request(firstPath + "/pipeline-versions", "PUT", { pipelineVersionIds: [first.id] }))
        .status,
    ).toBe(200);
    expect(
      (
        await request(secondPath + "/pipeline-versions", "PUT", {
          pipelineVersionIds: [first.id, second.id],
        })
      ).status,
    ).toBe(200);
    expect((await request(firstPath, "DELETE")).status).toBe(204);
    expect(
      await database.db.$count(
        experimentPipelineVersions,
        eq(experimentPipelineVersions.experimentId, firstId),
      ),
    ).toBe(0);
    expect(await database.db.$count(pipelineVersions, eq(pipelineVersions.id, first.id))).toBe(1);

    expect(
      (await request(`${projectId}/pipelines/${firstPipeline.pipeline.id}`, "DELETE")).status,
    ).toBe(204);
    expect(await (await request(secondPath + "/pipeline-versions")).json()).toEqual([
      expect.objectContaining({ pipelineVersionId: second.id }),
    ]);
    expect((await request(projectId, "DELETE")).status).toBe(204);
    expect(
      await database.db.$count(
        experimentPipelineVersions,
        eq(experimentPipelineVersions.experimentId, secondId),
      ),
    ).toBe(0);
  });
});
