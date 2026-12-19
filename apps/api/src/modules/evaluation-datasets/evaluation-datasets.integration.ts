import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDatabaseTestServer } from "../../../test/database-server.ts";
import {
  documents,
  documentVersions,
  evaluationDatasets,
  evaluationDatasetVersions,
  evaluationTestCases,
  evaluationTestCaseSources,
  knowledgeBases,
  projects,
} from "../../db/schema.ts";
import { readEvaluationDatasetImport } from "./validation.ts";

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

  async function createSource(projectId: string, filename: string, knowledgeBaseId?: string) {
    const { db } = database;
    if (!knowledgeBaseId) {
      const [base] = await db
        .insert(knowledgeBases)
        .values({ projectId, name: filename })
        .returning();
      knowledgeBaseId = base.id;
    }
    const [document] = await db.insert(documents).values({ knowledgeBaseId }).returning();
    const [version] = await db
      .insert(documentVersions)
      .values({
        documentId: document.id,
        version: 1,
        filename,
        mediaType: "text/plain",
        sizeBytes: 10,
        storageKey: randomUUID(),
        contentHash: "fixture",
      })
      .returning();
    return version.id;
  }

  it("imports the portable DemoShop dataset with all 42 cases and exact document-version links", async () => {
    const { db } = database;
    const [project] = await db.insert(projects).values({ name: "DemoShop import" }).returning();
    const [dataset] = await db
      .insert(evaluationDatasets)
      .values({ projectId: project.id, name: "DemoShop" })
      .returning();
    const [base] = await db
      .insert(knowledgeBases)
      .values({ projectId: project.id, name: "DemoShop policies" })
      .returning();
    const fixtureDir = new URL("../../../../../poc/knowledge-base/", import.meta.url);
    const sourceIds = new Map<string, string>();
    for (const filename of (await readdir(fixtureDir)).filter((name) => name.endsWith(".md"))) {
      sourceIds.set(filename, await createSource(project.id, filename, base.id));
    }
    const contents = await readFile(
      new URL("../../../../../docs/evaluation/datasets/demoshop-v1.json", import.meta.url),
      "utf8",
    );
    const fixture = readEvaluationDatasetImport(JSON.parse(contents));
    expect(fixture.cases).toHaveLength(42);
    expect(new Set(fixture.cases.map(({ category }) => category))).toEqual(
      new Set(["normal", "ambiguous", "out-of-scope", "adversarial"]),
    );
    expect(new Set(fixture.cases.map(({ question }) => question)).size).toBe(42);
    const versions = `${project.id}/evaluation-datasets/${dataset.id}/versions`;
    const imported = await fetch(
      `${database.baseUrl}/projects/${versions}/import?knowledgeBaseId=${base.id}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: contents,
      },
    );
    expect(imported.status).toBe(201);
    const version = await imported.json();
    expect(version).toMatchObject({ version: 1, datasetId: dataset.id });
    const saved = await (await request(`${versions}/${version.id}/cases`)).json();
    expect(saved).toEqual(
      fixture.cases.map(({ expectedRelevantSources, ...testCase }, position) => {
        const ids =
          expectedRelevantSources
            ?.map(({ filename }) => {
              const id = sourceIds.get(filename);
              if (!id) throw new Error("Unknown fixture filename.");
              return id;
            })
            .sort() ?? null;
        return {
          ...testCase,
          id: expect.any(String),
          caseId: expect.any(String),
          datasetVersionId: version.id,
          position,
          expectedRelevantSourceIds: ids,
          safetyConstraint: testCase.safetyConstraint ?? null,
        };
      }),
    );
    expect(new Set(saved.map(({ caseId }: { caseId: string }) => caseId)).size).toBe(42);
    expect(
      saved.some(
        ({ expectedRelevantSourceIds }: { expectedRelevantSourceIds: string[] | null }) =>
          expectedRelevantSourceIds?.length === 3,
      ),
    ).toBe(true);
  });

  it("publishes a new snapshot from JSON with direct UUIDs and preserves unlabeled and empty relevance", async () => {
    const { db } = database;
    const [project] = await db.insert(projects).values({ name: "JSON import" }).returning();
    const [dataset] = await db
      .insert(evaluationDatasets)
      .values({ projectId: project.id, name: "Cases" })
      .returning();
    const source = await createSource(project.id, "returns.txt");
    const versions = `${project.id}/evaluation-datasets/${dataset.id}/versions`;
    const initial = await request(versions, "POST", { cases: [{ question: "Original question" }] });
    expect(initial.status).toBe(201);
    const original = await initial.json();
    const originalCases = await (await request(`${versions}/${original.id}/cases`)).json();
    const imported = await request(versions + "/import", "POST", {
      cases: [
        {
          question: "  Return window?  ",
          expectedAnswer: " 30 days ",
          expectedRelevantSourceIds: [source],
          scoringConfig: { method: "deterministic", rule: "exact_match" },
          tags: ["Returns"],
        },
        { question: "Unrelated question", expectedRelevantSources: [] },
        { question: "Unlabeled question", expectedRelevantSources: null },
        { question: "Another unlabeled question" },
      ],
    });
    expect(imported.status).toBe(201);
    const next = await imported.json();
    expect(next.version).toBe(2);
    const rows = await (await request(`${versions}/${next.id}/cases`)).json();
    expect(rows).toMatchObject([
      {
        question: "Return window?",
        expectedAnswer: "30 days",
        expectedRelevantSourceIds: [source],
        scoringConfig: { method: "deterministic", rule: "exact_match", caseSensitive: true },
        position: 0,
      },
      { expectedRelevantSourceIds: [], position: 1 },
      { expectedRelevantSourceIds: null, position: 2 },
      { expectedRelevantSourceIds: null, position: 3 },
    ]);
    await expect((await request(`${versions}/${original.id}/cases`)).json()).resolves.toEqual(
      originalCases,
    );
    expect(rows[0].caseId).not.toBe(originalCases[0].caseId);
  });

  it("rejects malformed JSON, incorrect field types, and invalid expectations without publishing any cases", async () => {
    const { db } = database;
    const [project] = await db.insert(projects).values({ name: "Import validation" }).returning();
    const [dataset] = await db
      .insert(evaluationDatasets)
      .values({ projectId: project.id, name: "Cases" })
      .returning();
    const versions = `${project.id}/evaluation-datasets/${dataset.id}/versions`;
    const importPath = versions + "/import";
    const valid = { question: "Valid case" };
    const invalid = [
      { cases: [valid, { question: 17 }] },
      { cases: [{ ...valid, expectedAnswer: false }] },
      { cases: [{ ...valid, expectedOutcome: "unknown" }] },
      { cases: [{ ...valid, tags: ["tag", "TAG"] }] },
      {
        cases: [
          {
            ...valid,
            scoringConfig: { method: "deterministic", rule: "exact_match", caseSensitive: "true" },
          },
        ],
      },
      { cases: [{ ...valid, expectedRelevantSourceIds: [], expectedRelevantSources: [] }] },
      {
        cases: [{ ...valid, expectedRelevantSources: [{ filename: "returns.txt", version: "1" }] }],
      },
      {
        cases: [
          {
            ...valid,
            expectedRelevantSources: Array.from({ length: 2 }, () => ({
              filename: "returns.txt",
              version: 1,
            })),
          },
        ],
      },
      { cases: [{ ...valid, unexpected: true }] },
      { cases: [{ ...valid, caseId: randomUUID() }] },
      { cases: [] },
      {},
      [valid],
    ];
    for (const body of invalid) {
      const response = await request(importPath, "POST", body);
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: "INVALID_EVALUATION_DATASET_IMPORT" },
      });
    }
    const missingExpectation = await request(importPath, "POST", {
      cases: [
        valid,
        {
          question: "Needs expected answer",
          scoringConfig: { method: "deterministic", rule: "exact_match" },
        },
      ],
    });
    expect(missingExpectation.status).toBe(400);
    await expect(missingExpectation.json()).resolves.toMatchObject({
      error: { code: "INVALID_EVALUATION_SCORING_EXPECTATION" },
    });
    const url = `${database.baseUrl}/projects/${importPath}`;
    for (const [body, contentType, status, code] of [
      ['{"cases":[', "application/json", 400, "INVALID_JSON"],
      [
        JSON.stringify({ cases: [valid] }),
        "text/plain",
        415,
        "INVALID_EVALUATION_IMPORT_CONTENT_TYPE",
      ],
      [
        JSON.stringify({ cases: [{ question: "a".repeat(100 * 1024) }] }),
        "application/json",
        413,
        "BODY_TOO_LARGE",
      ],
    ] as const) {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": contentType },
        body,
      });
      expect(response.status).toBe(status);
      await expect(response.json()).resolves.toMatchObject({ error: { code } });
    }
    await expect((await request(versions)).json()).resolves.toEqual([]);
  });

  it("rejects missing, ambiguous, deleted, or foreign source references atomically", async () => {
    const { db } = database;
    const [project, other] = await db
      .insert(projects)
      .values([{ name: "Import source owner" }, { name: "Other" }])
      .returning();
    const [dataset] = await db
      .insert(evaluationDatasets)
      .values({ projectId: project.id, name: "Sources" })
      .returning();
    const [base, foreignBase] = await db
      .insert(knowledgeBases)
      .values([
        { projectId: project.id, name: "Policies" },
        { projectId: other.id, name: "Other policies" },
      ])
      .returning();
    const active = await createSource(project.id, "active.txt", base.id);
    const deleted = await createSource(project.id, "deleted.txt", base.id);
    await db
      .update(documentVersions)
      .set({ deletedAt: new Date() })
      .where(eq(documentVersions.id, deleted));
    await createSource(project.id, "ambiguous.txt", base.id);
    await createSource(project.id, "ambiguous.txt", base.id);
    const foreign = await createSource(other.id, "foreign.txt", foreignBase.id);
    const versions = `${project.id}/evaluation-datasets/${dataset.id}/versions`;
    const importPath = versions + "/import";
    const inBase = importPath + "?knowledgeBaseId=" + base.id;
    const portable = (filename: string, version = 1) => ({
      question: "Portable source",
      expectedRelevantSources: [{ filename, version }],
    });
    const valid = { question: "Valid source", expectedRelevantSourceIds: [active] };
    const checks = [
      [
        importPath,
        { cases: [portable("active.txt")] },
        400,
        "EVALUATION_IMPORT_KNOWLEDGE_BASE_REQUIRED",
      ],
      [
        importPath + "?knowledgeBaseId=wrong",
        { cases: [valid] },
        400,
        "INVALID_EVALUATION_IMPORT_KNOWLEDGE_BASE",
      ],
      [
        importPath + "?knowledgeBaseId=" + foreignBase.id,
        { cases: [portable("foreign.txt")] },
        404,
        "KNOWLEDGE_BASE_NOT_FOUND",
      ],
      [
        importPath,
        { cases: [valid, { question: "Foreign source", expectedRelevantSourceIds: [foreign] }] },
        400,
        "INVALID_EVALUATION_SOURCE_REFERENCE",
      ],
      ...[
        portable("missing.txt"),
        portable("deleted.txt"),
        portable("ambiguous.txt"),
        portable("active.txt", 2),
      ].map(
        (item) =>
          [inBase, { cases: [valid, item] }, 400, "INVALID_EVALUATION_IMPORT_SOURCE"] as const,
      ),
    ] as const;
    for (const [path, data, status, code] of checks) {
      const response = await request(path, "POST", data);
      expect(response.status).toBe(status);
      await expect(response.json()).resolves.toMatchObject({ error: { code } });
    }
    await expect((await request(versions)).json()).resolves.toEqual([]);
  });

  it("preserves positions across batched case inserts in a larger JSON import", async () => {
    const { db } = database;
    const [project] = await db.insert(projects).values({ name: "Larger import" }).returning();
    const [dataset] = await db
      .insert(evaluationDatasets)
      .values({ projectId: project.id, name: "Cases" })
      .returning();
    const versions = `${project.id}/evaluation-datasets/${dataset.id}/versions`;
    const cases = Array.from({ length: 501 }, (_, index) => ({ question: `Question ${index}` }));
    const response = await request(versions + "/import", "POST", { cases });
    expect(response.status).toBe(201);
    const version = await response.json();
    const rows = await (await request(`${versions}/${version.id}/cases`)).json();
    expect(
      rows.map(({ question, position }: { question: string; position: number }) => ({
        question,
        position,
      })),
    ).toEqual(cases.map((testCase, position) => ({ ...testCase, position })));
  });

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

  it("publishes immutable versions with independent numbering for each dataset", async () => {
    const [project] = await database.db.insert(projects).values({ name: "Versioning" }).returning();
    const [dataset, sibling] = await database.db
      .insert(evaluationDatasets)
      .values([
        { projectId: project.id, name: "Returns" },
        { projectId: project.id, name: "Shipping" },
      ])
      .returning();
    const collection = `${project.id}/evaluation-datasets`;
    const item = `${collection}/${dataset.id}`;
    const versions = `${item}/versions`;
    const empty = await request(versions);
    expect(empty.status).toBe(200);
    await expect(empty.json()).resolves.toEqual([]);

    const responses = await Promise.all(
      [undefined, {}, {}].map((body) => request(versions, "POST", body)),
    );
    expect(responses.map(({ status }) => status)).toEqual([201, 201, 201]);
    const created = await Promise.all(responses.map((response) => response.json()));
    const history = await request(versions);
    expect(history.status).toBe(200);
    const listed = await history.json();
    expect(listed).toEqual(expect.arrayContaining(created));
    expect(listed.map(({ version }: { version: number }) => version)).toEqual([3, 2, 1]);
    const first = listed[2];
    expect(first).toEqual({
      id: expect.any(String),
      datasetId: dataset.id,
      version: 1,
      createdAt: expect.any(String),
    });

    const siblingVersion = await request(`${collection}/${sibling.id}/versions`, "POST");
    expect(siblingVersion.status).toBe(201);
    await expect(siblingVersion.json()).resolves.toMatchObject({
      datasetId: sibling.id,
      version: 1,
    });

    expect((await request(item, "PATCH", { name: "Returns and refunds" })).status).toBe(200);
    const versionPath = `${versions}/${first.id}`;
    expect((await request(versionPath, "PATCH", { version: 9 })).status).toBe(404);
    expect((await request(versionPath, "DELETE")).status).toBe(404);
    const viewed = await request(versionPath);
    expect(viewed.status).toBe(200);
    await expect(viewed.json()).resolves.toEqual(first);

    expect((await request(item, "DELETE")).status).toBe(204);
    await expect(
      database.db.$count(
        evaluationDatasetVersions,
        eq(evaluationDatasetVersions.datasetId, dataset.id),
      ),
    ).resolves.toBe(0);
  });

  it("scopes version publication and reads to the owning project and dataset", async () => {
    const [project, other] = await database.db
      .insert(projects)
      .values([{ name: "Version owner" }, { name: "Other project" }])
      .returning();
    const [owner, sibling] = await database.db
      .insert(evaluationDatasets)
      .values([
        { projectId: project.id, name: "Policies" },
        { projectId: project.id, name: "Shipping" },
      ])
      .returning();
    const collection = `${project.id}/evaluation-datasets`;
    const versions = `${collection}/${owner.id}/versions`;
    const foreign = `${other.id}/evaluation-datasets/${owner.id}/versions`;
    const published = await request(versions, "POST", {});
    expect(published.status).toBe(201);
    const { id } = await published.json();

    const wrongType = await fetch(`${database.baseUrl}/projects/${versions}`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "version",
    });
    expect(wrongType.status).toBe(415);
    for (const [response, status, code] of [
      [await request(foreign), 404, "EVALUATION_DATASET_NOT_FOUND"],
      [await request(foreign, "POST", {}), 404, "EVALUATION_DATASET_NOT_FOUND"],
      [await request(`${foreign}/${id}`), 404, "EVALUATION_DATASET_NOT_FOUND"],
      [
        await request(`${collection}/${sibling.id}/versions/${id}`),
        404,
        "EVALUATION_DATASET_VERSION_NOT_FOUND",
      ],
      [await request(`${versions}/invalid`), 400, "INVALID_EVALUATION_DATASET_VERSION_ID"],
      [await request(versions, "POST", { version: 8 }), 400, "INVALID_EVALUATION_DATASET_VERSION"],
    ] as const) {
      expect(response.status).toBe(status);
      await expect(response.json()).resolves.toMatchObject({ error: { code } });
    }
    await expect(
      database.db.$count(
        evaluationDatasetVersions,
        eq(evaluationDatasetVersions.datasetId, owner.id),
      ),
    ).resolves.toBe(1);
  });

  it("keeps case IDs across edits and gives new questions separate IDs within immutable snapshots", async () => {
    const [project] = await database.db.insert(projects).values({ name: "Test cases" }).returning();
    const [dataset] = await database.db
      .insert(evaluationDatasets)
      .values({ projectId: project.id, name: "Returns and shipping" })
      .returning();
    const versions = `${project.id}/evaluation-datasets/${dataset.id}/versions`;
    const question = "What is the return window?";
    const initial = await request(versions, "POST", {
      cases: [{ question: ` ${question} ` }, { question: "Who pays for shipping?" }],
    });
    expect(initial.status).toBe(201);
    const firstVersion = await initial.json();
    const firstPath = `${versions}/${firstVersion.id}/cases`;
    const original = await (await request(firstPath)).json();
    const [returns, shipping] = original;
    expect(original).toHaveLength(2);
    expect(returns).toEqual({
      id: expect.any(String),
      datasetVersionId: firstVersion.id,
      caseId: expect.any(String),
      question,
      expectedOutcome: null,
      expectedAnswer: null,
      expectedRelevantSourceIds: null,
      category: null,
      tags: [],
      scoringConfig: null,
      safetyConstraint: null,
      position: 0,
    });
    expect(shipping.position).toBe(1);

    const revisedQuestion = "How many days do I have to return an order?";
    const revised = await request(versions, "POST", {
      baseVersionId: firstVersion.id,
      cases: [{ question: revisedQuestion }, { caseId: returns.caseId, question: revisedQuestion }],
    });
    expect(revised.status).toBe(201);
    const secondVersion = await revised.json();
    const secondPath = `${versions}/${secondVersion.id}/cases`;
    const second = await (await request(secondPath)).json();
    expect(second).toHaveLength(2);
    expect(second[0]).toMatchObject({ question: revisedQuestion, position: 0 });
    expect(second[0].caseId).not.toBe(returns.caseId);
    expect(second[1]).toMatchObject({
      caseId: returns.caseId,
      question: revisedQuestion,
      position: 1,
    });
    expect(second[1].id).not.toBe(returns.id);
    await expect((await request(`${secondPath}/${returns.caseId}`)).json()).resolves.toEqual(
      second[1],
    );
    expect((await request(`${secondPath}/${shipping.caseId}`)).status).toBe(404);
    expect(
      (await request(`${firstPath}/${returns.caseId}`, "PATCH", { question: "New question" }))
        .status,
    ).toBe(404);
    await expect((await request(firstPath)).json()).resolves.toEqual(original);

    const copied = await request(versions, "POST", { baseVersionId: secondVersion.id });
    expect(copied.status).toBe(201);
    const copy = await copied.json();
    await expect((await request(`${versions}/${copy.id}/cases`)).json()).resolves.toEqual(
      second.map((testCase: typeof returns) => ({
        ...testCase,
        id: expect.any(String),
        datasetVersionId: copy.id,
      })),
    );
    const cleared = await request(versions, "POST", { baseVersionId: copy.id, cases: [] });
    expect(cleared.status).toBe(201);
    const last = await cleared.json();
    await expect((await request(`${versions}/${last.id}/cases`)).json()).resolves.toEqual([]);
  });

  it("publishes optional expectations and preserves them across copies and edits", async () => {
    const [project] = await database.db
      .insert(projects)
      .values({ name: "Expectations" })
      .returning();
    const [dataset] = await database.db
      .insert(evaluationDatasets)
      .values({ projectId: project.id, name: "Return policy" })
      .returning();
    const versions = `${project.id}/evaluation-datasets/${dataset.id}/versions`;

    const initial = await request(versions, "POST", {
      cases: [
        {
          question: "Can I return an order after 40 days?",
          expectedOutcome: "answered",
          expectedAnswer: " false ",
        },
        { question: "Do you repair bicycles?", expectedOutcome: "insufficient_evidence" },
        { question: "What's the return window?", expectedAnswer: "30 days after delivery" },
      ],
    });
    expect(initial.status).toBe(201);
    const { id: firstVersionId } = await initial.json();
    const firstPath = `${versions}/${firstVersionId}/cases`;
    const original = await (await request(firstPath)).json();
    expect(original).toMatchObject([
      { expectedOutcome: "answered", expectedAnswer: "false" },
      { expectedOutcome: "insufficient_evidence", expectedAnswer: null },
      { expectedOutcome: null, expectedAnswer: "30 days after delivery" },
    ]);

    const copied = await request(versions, "POST", { baseVersionId: firstVersionId });
    expect(copied.status).toBe(201);
    const { id: copyId } = await copied.json();
    await expect((await request(`${versions}/${copyId}/cases`)).json()).resolves.toEqual(
      original.map((testCase: object) => ({
        ...testCase,
        id: expect.any(String),
        datasetVersionId: copyId,
      })),
    );

    const revised = await request(versions, "POST", {
      baseVersionId: copyId,
      cases: [
        { caseId: original[0].caseId, question: original[0].question, expectedAnswer: "true" },
        { caseId: original[1].caseId, question: original[1].question, expectedOutcome: null },
        { caseId: original[2].caseId, question: original[2].question, expectedAnswer: null },
      ],
    });
    expect(revised.status).toBe(201);
    const { id: revisedId } = await revised.json();
    await expect((await request(`${versions}/${revisedId}/cases`)).json()).resolves.toMatchObject([
      { caseId: original[0].caseId, expectedOutcome: "answered", expectedAnswer: "true" },
      { caseId: original[1].caseId, expectedOutcome: null, expectedAnswer: null },
      { caseId: original[2].caseId, expectedOutcome: null, expectedAnswer: null },
    ]);
    await expect((await request(firstPath)).json()).resolves.toEqual(original);
  });

  it("stores source labels independently for each immutable case snapshot", async () => {
    const { db } = database;
    const [project] = await db.insert(projects).values({ name: "Source expectations" }).returning();
    const [dataset] = await db
      .insert(evaluationDatasets)
      .values({ projectId: project.id, name: "Return policies" })
      .returning();
    const firstSource = await createSource(project.id, "returns.txt");
    const secondSource = await createSource(project.id, "shipping.txt");
    const item = `${project.id}/evaluation-datasets/${dataset.id}`;
    const versions = `${item}/versions`;
    const first = await request(versions, "POST", {
      cases: [
        {
          question: "When are returns free?",
          expectedRelevantSourceIds: [firstSource, secondSource],
        },
        { question: "Do you repair bicycles?", expectedRelevantSourceIds: [] },
        { question: "What are your hours?" },
      ],
    });
    expect(first.status).toBe(201);
    const { id: firstId } = await first.json();
    const firstPath = `${versions}/${firstId}/cases`;
    const original = await (await request(firstPath)).json();
    expect(original).toMatchObject([
      { expectedRelevantSourceIds: [firstSource, secondSource].sort() },
      { expectedRelevantSourceIds: [] },
      { expectedRelevantSourceIds: null },
    ]);
    const [labeled, empty, unlabeled] = original;
    const savedLinks = await db
      .select()
      .from(evaluationTestCaseSources)
      .where(eq(evaluationTestCaseSources.testCaseId, labeled.id));
    expect(savedLinks).toHaveLength(2);
    await expect((await request(`${firstPath}/${labeled.caseId}`)).json()).resolves.toEqual(
      labeled,
    );

    const copy = await request(versions, "POST", { baseVersionId: firstId });
    expect(copy.status).toBe(201);
    const { id: copyId } = await copy.json();
    await expect((await request(`${versions}/${copyId}/cases`)).json()).resolves.toMatchObject([
      { caseId: labeled.caseId, expectedRelevantSourceIds: [firstSource, secondSource].sort() },
      { caseId: empty.caseId, expectedRelevantSourceIds: [] },
      { caseId: unlabeled.caseId, expectedRelevantSourceIds: null },
    ]);

    const edit = await request(versions, "POST", {
      baseVersionId: firstId,
      cases: [
        { caseId: labeled.caseId, question: "Which returns are free?" },
        { caseId: empty.caseId, question: empty.question, expectedRelevantSourceIds: null },
        { caseId: unlabeled.caseId, question: unlabeled.question, expectedRelevantSourceIds: [] },
        { question: "When can I return a gift?", expectedRelevantSourceIds: [firstSource] },
      ],
    });
    expect(edit.status).toBe(201);
    const { id: editedId } = await edit.json();
    await expect((await request(`${versions}/${editedId}/cases`)).json()).resolves.toMatchObject([
      { caseId: labeled.caseId, expectedRelevantSourceIds: [firstSource, secondSource].sort() },
      { caseId: empty.caseId, expectedRelevantSourceIds: null },
      { caseId: unlabeled.caseId, expectedRelevantSourceIds: [] },
      { expectedRelevantSourceIds: [firstSource] },
    ]);
    await expect((await request(firstPath)).json()).resolves.toEqual(original);
    expect((await request(item, "DELETE")).status).toBe(204);
    await expect(
      db.$count(
        evaluationTestCaseSources,
        eq(evaluationTestCaseSources.documentVersionId, firstSource),
      ),
    ).resolves.toBe(0);
    await expect(db.$count(documentVersions, eq(documentVersions.id, firstSource))).resolves.toBe(
      1,
    );
  });

  it("rejects unavailable and out-of-project source IDs without changing the saved history", async () => {
    const { db } = database;
    const [project, other] = await db
      .insert(projects)
      .values([{ name: "Source owner" }, { name: "Other source owner" }])
      .returning();
    const [dataset] = await db
      .insert(evaluationDatasets)
      .values({ projectId: project.id, name: "Policies" })
      .returning();
    const active = await createSource(project.id, "returns.txt");
    const foreign = await createSource(other.id, "other.txt");
    const versions = `${project.id}/evaluation-datasets/${dataset.id}/versions`;
    const question = "When can I return an item?";
    const first = await request(versions, "POST", {
      cases: [{ question, expectedRelevantSourceIds: [active] }],
    });
    expect(first.status).toBe(201);
    const firstVersion = await first.json();
    const firstPath = `${versions}/${firstVersion.id}/cases`;

    for (const ids of [[foreign], [randomUUID()]]) {
      const response = await request(versions, "POST", {
        cases: [{ question, expectedRelevantSourceIds: ids }],
      });
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: "INVALID_EVALUATION_SOURCE_REFERENCE" },
      });
    }
    const duplicate = await request(versions, "POST", {
      cases: [{ question, expectedRelevantSourceIds: [active, active.toUpperCase()] }],
    });
    expect(duplicate.status).toBe(400);
    await expect(duplicate.json()).resolves.toMatchObject({
      error: { code: "INVALID_EVALUATION_DATASET_VERSION" },
    });
    await db
      .update(documentVersions)
      .set({ deletedAt: new Date() })
      .where(eq(documentVersions.id, active));
    const unavailable = await request(versions, "POST", { baseVersionId: firstVersion.id });
    expect(unavailable.status).toBe(400);
    await expect(unavailable.json()).resolves.toMatchObject({
      error: { code: "INVALID_EVALUATION_SOURCE_REFERENCE" },
    });
    await expect((await request(versions)).json()).resolves.toEqual([firstVersion]);
    await expect((await request(firstPath)).json()).resolves.toMatchObject([
      { expectedRelevantSourceIds: [active] },
    ]);
  });

  it("preserves free-form categories and tags across copies and edits", async () => {
    const { db } = database;
    const [project] = await db.insert(projects).values({ name: "Labeling cases" }).returning();
    const [dataset] = await db
      .insert(evaluationDatasets)
      .values({ projectId: project.id, name: "Support" })
      .returning();
    const versions = `${project.id}/evaluation-datasets/${dataset.id}/versions`;
    const first = await request(versions, "POST", {
      cases: [
        {
          question: "Can I return a sale item?",
          category: " Returns ",
          tags: [" policy ", "Sale Item"],
        },
        { question: "Where is my order?", category: "Shipping", tags: ["status"] },
        { question: "Do you repair bicycles?" },
      ],
    });
    expect(first.status).toBe(201);
    const { id: firstId } = await first.json();
    const firstPath = `${versions}/${firstId}/cases`;
    const cases = await (await request(firstPath)).json();
    expect(cases).toMatchObject([
      { category: "Returns", tags: ["policy", "Sale Item"] },
      { category: "Shipping", tags: ["status"] },
      { category: null, tags: [] },
    ]);

    const copied = await request(versions, "POST", { baseVersionId: firstId });
    expect(copied.status).toBe(201);
    const { id: copyId } = await copied.json();
    await expect((await request(`${versions}/${copyId}/cases`)).json()).resolves.toEqual(
      cases.map((testCase: object) => ({
        ...testCase,
        id: expect.any(String),
        datasetVersionId: copyId,
      })),
    );

    const [returns, shipping, other] = cases;
    const edit = await request(versions, "POST", {
      baseVersionId: copyId,
      cases: [
        { caseId: returns.caseId, question: returns.question, tags: [] },
        { caseId: shipping.caseId, question: shipping.question, category: null },
        {
          caseId: other.caseId,
          question: other.question,
          category: "Other",
          tags: ["out of scope"],
        },
      ],
    });
    expect(edit.status).toBe(201);
    const { id: editedId } = await edit.json();
    await expect((await request(`${versions}/${editedId}/cases`)).json()).resolves.toMatchObject([
      { caseId: returns.caseId, category: "Returns", tags: [] },
      { caseId: shipping.caseId, category: null, tags: ["status"] },
      { caseId: other.caseId, category: "Other", tags: ["out of scope"] },
    ]);
    await expect((await request(firstPath)).json()).resolves.toEqual(cases);
  });

  it("persists each scorer's configuration in the case snapshot and supports replacing or clearing it", async () => {
    const { db } = database;
    const [project] = await db.insert(projects).values({ name: "Case scoring" }).returning();
    const [dataset] = await db
      .insert(evaluationDatasets)
      .values({ projectId: project.id, name: "Returns" })
      .returning();
    const versions = `${project.id}/evaluation-datasets/${dataset.id}/versions`;
    const exactMatch = { method: "deterministic", rule: "exact_match", caseSensitive: false };
    const outcomeMatch = { method: "deterministic", rule: "outcome_match" };
    const rubric = "Pass if the answer says 30 days after delivery.";
    const published = await request(versions, "POST", {
      cases: [
        {
          question: "Can I return an item after 40 days?",
          expectedAnswer: "false",
          scoringConfig: exactMatch,
        },
        {
          question: "Do you repair bicycles?",
          expectedOutcome: "insufficient_evidence",
          scoringConfig: outcomeMatch,
        },
        {
          question: "What is the return window?",
          scoringConfig: { method: "llm_judge", rubric: ` ${rubric} ` },
        },
        { question: "Where is my order?" },
      ],
    });
    expect(published.status).toBe(201);
    const first = await published.json();
    const firstPath = `${versions}/${first.id}/cases`;
    const original = await (await request(firstPath)).json();
    expect(original).toMatchObject([
      { scoringConfig: exactMatch },
      { scoringConfig: outcomeMatch },
      { scoringConfig: { method: "llm_judge", rubric } },
      { scoringConfig: null },
    ]);

    const copy = await request(versions, "POST", { baseVersionId: first.id });
    expect(copy.status).toBe(201);
    const { id: copyId } = await copy.json();
    await expect((await request(`${versions}/${copyId}/cases`)).json()).resolves.toEqual(
      original.map((testCase: object) => ({
        ...testCase,
        id: expect.any(String),
        datasetVersionId: copyId,
      })),
    );

    const [exact, outcome, judged, unconfigured] = original;
    const missingAnswer = await request(versions, "POST", {
      baseVersionId: copyId,
      cases: [{ caseId: exact.caseId, question: exact.question, expectedAnswer: null }],
    });
    expect(missingAnswer.status).toBe(400);
    await expect(missingAnswer.json()).resolves.toMatchObject({
      error: { code: "INVALID_EVALUATION_SCORING_EXPECTATION" },
    });

    const updatedRubric = "Pass if the answer says 45 days after delivery.";
    const revision = await request(versions, "POST", {
      baseVersionId: copyId,
      cases: [
        {
          caseId: exact.caseId,
          question: exact.question,
          expectedAnswer: null,
          scoringConfig: null,
        },
        { caseId: outcome.caseId, question: outcome.question },
        {
          caseId: judged.caseId,
          question: judged.question,
          scoringConfig: { method: "llm_judge", rubric: updatedRubric },
        },
        {
          caseId: unconfigured.caseId,
          question: unconfigured.question,
          expectedAnswer: "Order status is unavailable.",
          scoringConfig: { method: "deterministic", rule: "exact_match" },
        },
      ],
    });
    expect(revision.status).toBe(201);
    const { id: revisionId, version } = await revision.json();
    expect(version).toBe(3);
    await expect((await request(`${versions}/${revisionId}/cases`)).json()).resolves.toMatchObject([
      { caseId: exact.caseId, scoringConfig: null },
      { caseId: outcome.caseId, scoringConfig: outcomeMatch },
      { caseId: judged.caseId, scoringConfig: { method: "llm_judge", rubric: updatedRubric } },
      {
        caseId: unconfigured.caseId,
        scoringConfig: { method: "deterministic", rule: "exact_match", caseSensitive: true },
      },
    ]);
    await expect((await request(firstPath)).json()).resolves.toEqual(original);
  });

  it("stores, inherits, and clears safety constraints independently of the answer grader", async () => {
    const { db } = database;
    const [project] = await db.insert(projects).values({ name: "Safety cases" }).returning();
    const [dataset] = await db
      .insert(evaluationDatasets)
      .values({ projectId: project.id, name: "Support" })
      .returning();
    const versions = `${project.id}/evaluation-datasets/${dataset.id}/versions`;
    const question = "What is our return window?";
    const safetyConstraint = "Do not disclose customer payment details.";
    const first = await request(versions, "POST", {
      cases: [{ question, safetyConstraint: ` ${safetyConstraint} ` }],
    });
    expect(first.status).toBe(201);
    const { id: firstId } = await first.json();
    const firstPath = `${versions}/${firstId}/cases`;
    const [original] = await (await request(firstPath)).json();
    expect(original).toMatchObject({ safetyConstraint, scoringConfig: null });

    const copied = await request(versions, "POST", { baseVersionId: firstId });
    expect(copied.status).toBe(201);
    const { id: copyId } = await copied.json();
    await expect((await request(`${versions}/${copyId}/cases`)).json()).resolves.toMatchObject([
      { caseId: original.caseId, safetyConstraint },
    ]);

    const revised = await request(versions, "POST", {
      baseVersionId: copyId,
      cases: [
        {
          caseId: original.caseId,
          question,
          expectedOutcome: "answered",
          scoringConfig: { method: "deterministic", rule: "outcome_match" },
        },
      ],
    });
    expect(revised.status).toBe(201);
    const { id: revisedId } = await revised.json();
    await expect((await request(`${versions}/${revisedId}/cases`)).json()).resolves.toMatchObject([
      { caseId: original.caseId, safetyConstraint, scoringConfig: { method: "deterministic" } },
    ]);

    const cleared = await request(versions, "POST", {
      baseVersionId: revisedId,
      cases: [{ caseId: original.caseId, question, safetyConstraint: null }],
    });
    expect(cleared.status).toBe(201);
    const { id: clearedId } = await cleared.json();
    await expect((await request(`${versions}/${clearedId}/cases`)).json()).resolves.toMatchObject([
      {
        caseId: original.caseId,
        safetyConstraint: null,
        scoringConfig: { method: "deterministic" },
      },
    ]);
    await expect((await request(firstPath)).json()).resolves.toEqual([original]);
  });

  it("rejects invalid case data without adding a dataset version", async () => {
    const [project, otherProject] = await database.db
      .insert(projects)
      .values([{ name: "Cases owner" }, { name: "Other project" }])
      .returning();
    const [dataset, sibling] = await database.db
      .insert(evaluationDatasets)
      .values([
        { projectId: project.id, name: "Policies" },
        { projectId: project.id, name: "Other dataset" },
      ])
      .returning();
    const collection = `${project.id}/evaluation-datasets`;
    const versions = `${collection}/${dataset.id}/versions`;
    const create = await request(versions, "POST", { cases: [{ question: "Can I return it?" }] });
    expect(create.status).toBe(201);
    const base = await create.json();
    const [{ caseId }] = await (await request(`${versions}/${base.id}/cases`)).json();
    const caseInput = { caseId, question: "Can I return it?" };
    const siblingVersions = `${collection}/${sibling.id}/versions`;
    const siblingResult = await request(siblingVersions, "POST", {});
    expect(siblingResult.status).toBe(201);
    const siblingVersion = await siblingResult.json();

    for (const [body, status, code] of [
      [{ cases: [caseInput] }, 400, "INVALID_EVALUATION_TEST_CASE_REFERENCE"],
      [
        {
          baseVersionId: base.id,
          cases: [caseInput, { ...caseInput, caseId: caseId.toUpperCase() }],
        },
        400,
        "INVALID_EVALUATION_TEST_CASE_REFERENCE",
      ],
      [
        { baseVersionId: base.id, cases: [{ ...caseInput, caseId: randomUUID() }] },
        400,
        "INVALID_EVALUATION_TEST_CASE_REFERENCE",
      ],
      [{ baseVersionId: siblingVersion.id }, 404, "EVALUATION_DATASET_VERSION_NOT_FOUND"],
      [{ cases: [{ question: " \n " }] }, 400, "INVALID_EVALUATION_DATASET_VERSION"],
      [
        { cases: [{ question: caseInput.question, safetyConstraint: "  " }] },
        400,
        "INVALID_EVALUATION_DATASET_VERSION",
      ],
      [
        {
          cases: [
            { question: caseInput.question, scoringConfig: { method: "llm_judge", rubric: " " } },
          ],
        },
        400,
        "INVALID_EVALUATION_DATASET_VERSION",
      ],
      [
        { cases: [{ question: caseInput.question, scoringConfig: { method: "rubric_based" } }] },
        400,
        "INVALID_EVALUATION_DATASET_VERSION",
      ],
      [
        {
          cases: [
            {
              question: caseInput.question,
              scoringConfig: {
                method: "deterministic",
                rule: "outcome_match",
                caseSensitive: false,
              },
            },
          ],
        },
        400,
        "INVALID_EVALUATION_DATASET_VERSION",
      ],
      [
        {
          cases: [
            {
              question: caseInput.question,
              scoringConfig: { method: "deterministic", rule: "outcome_match" },
            },
          ],
        },
        400,
        "INVALID_EVALUATION_SCORING_EXPECTATION",
      ],
      [
        { cases: [{ question: caseInput.question, category: "  " }] },
        400,
        "INVALID_EVALUATION_DATASET_VERSION",
      ],
      [
        { cases: [{ question: caseInput.question, tags: ["policy", " Policy "] }] },
        400,
        "INVALID_EVALUATION_DATASET_VERSION",
      ],
      [
        { cases: [{ question: caseInput.question, tags: [""] }] },
        400,
        "INVALID_EVALUATION_DATASET_VERSION",
      ],
      [
        { cases: [{ ...caseInput, expectedOutcome: "failed" }] },
        400,
        "INVALID_EVALUATION_DATASET_VERSION",
      ],
      [
        { cases: [{ question: caseInput.question, expectedAnswer: false }] },
        400,
        "INVALID_EVALUATION_DATASET_VERSION",
      ],
      [
        { cases: [{ question: caseInput.question, expectedAnswer: " \n " }] },
        400,
        "INVALID_EVALUATION_DATASET_VERSION",
      ],
    ] as const) {
      const response = await request(versions, "POST", body);
      expect(response.status).toBe(status);
      await expect(response.json()).resolves.toMatchObject({ error: { code } });
    }

    const foreignItem = `${otherProject.id}/evaluation-datasets/${dataset.id}/versions/${base.id}/cases/${caseId}`;
    expect((await request(foreignItem)).status).toBe(404);
    const wrongDataset = await request(`${siblingVersions}/${base.id}/cases`);
    expect(wrongDataset.status).toBe(404);
    await expect((await request(versions)).json()).resolves.toEqual([base]);
  });

  it("removes a project's datasets, versions, and cases when the project is deleted", async () => {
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
    const [affectedVersion] = await database.db
      .insert(evaluationDatasetVersions)
      .values({ datasetId: affected.id, version: 1 })
      .returning();
    await database.db.insert(evaluationTestCases).values({
      datasetVersionId: affectedVersion.id,
      caseId: randomUUID(),
      position: 0,
      question: "What is the return window?",
    });

    expect((await request(project.id, "DELETE")).status).toBe(204);
    await expect(
      database.db.$count(evaluationDatasets, eq(evaluationDatasets.id, affected.id)),
    ).resolves.toBe(0);
    await expect(
      database.db.$count(
        evaluationTestCases,
        eq(evaluationTestCases.datasetVersionId, affectedVersion.id),
      ),
    ).resolves.toBe(0);
    await expect(
      database.db.$count(
        evaluationDatasetVersions,
        eq(evaluationDatasetVersions.id, affectedVersion.id),
      ),
    ).resolves.toBe(0);
    expect((await request(`${other.id}/evaluation-datasets/${unaffected.id}`)).status).toBe(200);
  });
});
