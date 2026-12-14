import { EventEmitter, once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import OpenAI from "openai";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startDatabaseTestServer } from "../../../test/database-server.ts";
import { embeddingSettings, type EmbeddingModel } from "../../ai/embeddings.ts";
import { documentChunks, indexVersionMembers, knowledgeBases, projects } from "../../db/schema.ts";
import type { ChunkingOptions } from "../documents/chunking.ts";
import { deleteDocumentVersion } from "../documents/deletion.service.ts";
import { runDocumentIngestion } from "../documents/ingestion.service.ts";
import { uploadDocument } from "../documents/upload.service.ts";
import { createRetriever, publishIndexVersion } from "./service.ts";

function embeddingVector(first: number, second = 0) {
  const vector = Array<number>(embeddingSettings.dimensions).fill(0);
  vector[0] = first;
  vector[1] = second;
  return vector;
}

function embeddingResponse(
  count: number,
  embedding = embeddingVector(1),
  model: EmbeddingModel = embeddingSettings.model,
) {
  return Response.json({
    model,
    usage: { prompt_tokens: count },
    data: Array.from({ length: count }, (_, index) => ({ index, embedding })),
  });
}

describe("project-scoped index versions", () => {
  let database: Awaited<ReturnType<typeof startDatabaseTestServer>>;
  let storageDirectory: string | undefined;
  const httpEmbeddingFetch = vi.fn<typeof globalThis.fetch>();

  beforeAll(async () => {
    storageDirectory = await mkdtemp(join(tmpdir(), "rag-lab-indexes-"));
    const retrievalClient = new OpenAI({ apiKey: "test-key", fetch: httpEmbeddingFetch });
    database = await startDatabaseTestServer(storageDirectory, retrievalClient);
  });

  afterAll(async () => {
    try {
      await database?.close();
    } finally {
      if (storageDirectory) await rm(storageDirectory, { recursive: true, force: true });
    }
  });

  async function createScope() {
    const { db } = database;
    const [project] = await db.insert(projects).values({ name: "Store" }).returning();
    const [knowledgeBase] = await db
      .insert(knowledgeBases)
      .values({ projectId: project.id, name: "Policies" })
      .returning();
    return { projectId: project.id, knowledgeBaseId: knowledgeBase.id };
  }

  function postJson(path: string, body: object) {
    return fetch(database.baseUrl + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  async function upload(
    scope: Awaited<ReturnType<typeof createScope>>,
    originalname: string,
    text: string,
  ) {
    const buffer = Buffer.from(text);
    return uploadDocument(database.db, storageDirectory!, scope, async () => ({
      originalname,
      size: buffer.length,
      buffer,
    }));
  }

  async function ingest(
    scope: Awaited<ReturnType<typeof createScope>>,
    documentVersionId: string,
    options: { chunking?: ChunkingOptions; embedding?: number[] } = {},
  ) {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementation(async (_request, requestInit) => {
        const { input } = JSON.parse(String(requestInit?.body)) as { input: string[] };
        return embeddingResponse(input.length, options.embedding);
      });
    const client = new OpenAI({ apiKey: "test-key", fetch });
    const result = await runDocumentIngestion(
      database.db,
      storageDirectory!,
      scope.projectId,
      scope.knowledgeBaseId,
      documentVersionId,
      { client, chunking: options.chunking },
    );
    expect(result?.run.status).toBe("ready");
    return result!.run;
  }

  it("reuses the same published chunk sets and searches only the selected version", async () => {
    const scope = await createScope();
    const { db } = database;
    const returns = await upload(
      scope,
      "returns.txt",
      "Customers can return unopened items within thirty days.",
    );
    const shipping = await upload(scope, "shipping.txt", "Orders ship for free.");
    const excluded = await upload(
      scope,
      "excluded.txt",
      "This source belongs to a different index.",
    );
    const full = await ingest(scope, returns.documentVersionId);
    const short = await ingest(scope, returns.documentVersionId, {
      chunking: { sizeTokens: 3, overlapTokens: 1 },
    });
    const retry = await ingest(scope, returns.documentVersionId);
    const shippingRun = await ingest(scope, shipping.documentVersionId);
    await ingest(scope, excluded.documentVersionId);

    const [index, repeatedIndex] = await Promise.all([
      publishIndexVersion(db, { ...scope, ingestionRunIds: [full.id, shippingRun.id] }),
      publishIndexVersion(db, { ...scope, ingestionRunIds: [shippingRun.id, retry.id] }),
    ]);
    expect(repeatedIndex.id).toBe(index.id);
    const alternate = await publishIndexVersion(db, {
      ...scope,
      ingestionRunIds: [short.id, shippingRun.id],
    });
    expect(alternate.id).not.toBe(index.id);
    await expect(
      publishIndexVersion(db, { ...scope, ingestionRunIds: [full.id, short.id] }),
    ).rejects.toMatchObject({ code: "INVALID_INDEX_MEMBERS" });

    const pipelinesPath = `/projects/${scope.projectId}/pipelines`;
    const created = await postJson(pipelinesPath, { name: "Chunking comparison" });
    expect(created.status).toBe(201);
    const { id: pipelineId } = await created.json();
    const versionsPath = `${pipelinesPath}/${pipelineId}/versions`;
    const shared = await postJson(versionsPath, { indexVersionId: index.id });
    const mixed = await postJson(versionsPath, { indexVersionId: alternate.id });
    expect([shared.status, mixed.status]).toEqual([201, 201]);
    const versions = await fetch(database.baseUrl + versionsPath);
    expect(versions.status).toBe(200);
    await expect(versions.json()).resolves.toMatchObject([
      {
        indexVersionId: alternate.id,
        configuration: {
          chunking: {
            variants: [
              { sizeTokens: 3, overlapTokens: 1 },
              { sizeTokens: 400, overlapTokens: 80 },
            ],
          },
        },
      },
      {
        indexVersionId: index.id,
        configuration: { chunking: { sizeTokens: 400, overlapTokens: 80 } },
      },
    ]);

    const embeddingFetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementation(async () => embeddingResponse(1));
    const retriever = createRetriever(
      db,
      new OpenAI({ apiKey: "test-key", fetch: embeddingFetch }),
    );
    const search = { projectId: scope.projectId, query: "How do I return an item?", topK: 20 };
    const result = await retriever.retrieve({ ...search, indexVersionId: index.id });
    expect(result.indexVersionId).toBe(index.id);
    expect(result.matches.map(({ filename }) => filename).sort()).toEqual([
      "returns.txt",
      "shipping.txt",
    ]);

    const comparison = await retriever.retrieve({ ...search, indexVersionId: alternate.id });
    const shortMatches = comparison.matches.filter(
      ({ documentVersionId }) => documentVersionId === returns.documentVersionId,
    );
    expect(shortMatches.length).toBeGreaterThan(1);
    expect(shortMatches).toHaveLength(short.chunkCount!);
    expect(comparison.matches).toHaveLength(shortMatches.length + 1);
    expect(comparison.matches.find(({ filename }) => filename === "shipping.txt")?.chunkId).toBe(
      result.matches.find(({ filename }) => filename === "shipping.txt")?.chunkId,
    );
    expect(embeddingFetch).toHaveBeenCalledTimes(2);
  });

  it("rejects foreign index and knowledge base IDs before embedding", async () => {
    const scope = await createScope();
    const other = await createScope();
    const { db } = database;
    const [otherBase] = await db
      .insert(knowledgeBases)
      .values({ projectId: scope.projectId, name: "Other base" })
      .returning();
    const source = await upload(scope, "returns.txt", "Returns are accepted.");
    const run = await ingest(scope, source.documentVersionId);
    const index = await publishIndexVersion(db, { ...scope, ingestionRunIds: [run.id] });

    await expect(
      publishIndexVersion(db, { ...scope, projectId: other.projectId, ingestionRunIds: [run.id] }),
    ).rejects.toMatchObject({ code: "KNOWLEDGE_BASE_NOT_FOUND" });
    await expect(
      publishIndexVersion(db, {
        ...scope,
        knowledgeBaseId: otherBase.id,
        ingestionRunIds: [run.id],
      }),
    ).rejects.toMatchObject({ code: "INDEX_MEMBERS_UNAVAILABLE" });

    const fetch = vi.fn<typeof globalThis.fetch>();
    const retriever = createRetriever(db, new OpenAI({ apiKey: "test-key", fetch }));
    await expect(
      retriever.retrieve({
        projectId: other.projectId,
        indexVersionId: index.id,
        query: "Returns?",
        topK: 5,
      }),
    ).rejects.toMatchObject({ status: 404, code: "INDEX_VERSION_NOT_FOUND" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("invalidates the whole index when a member disappears during query embedding", async () => {
    const scope = await createScope();
    const { db } = database;
    const returns = await upload(scope, "returns.txt", "Returns are accepted.");
    const shipping = await upload(scope, "shipping.txt", "Orders ship for free.");
    const returnsRun = await ingest(scope, returns.documentVersionId);
    const shippingRun = await ingest(scope, shipping.documentVersionId);
    const index = await publishIndexVersion(db, {
      ...scope,
      ingestionRunIds: [returnsRun.id, shippingRun.id],
    });

    const provider = new EventEmitter();
    const started = once(provider, "started");
    const resume = once(provider, "resume");
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => {
      provider.emit("started");
      await resume;
      return embeddingResponse(1);
    });
    const retriever = createRetriever(db, new OpenAI({ apiKey: "test-key", fetch }));
    const request = {
      projectId: scope.projectId,
      indexVersionId: index.id,
      query: "Returns?",
      topK: 5,
    };
    const inFlight = retriever.retrieve(request);
    try {
      await Promise.race([started, inFlight]);
      await deleteDocumentVersion(db, storageDirectory!, { ...scope, ...returns });
    } finally {
      provider.emit("resume");
    }
    await expect(inFlight).rejects.toMatchObject({ code: "INDEX_VERSION_UNAVAILABLE" });
    await expect(retriever.retrieve(request)).rejects.toMatchObject({
      code: "INDEX_VERSION_UNAVAILABLE",
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    await expect(
      db.$count(indexVersionMembers, eq(indexVersionMembers.indexVersionId, index.id)),
    ).resolves.toBe(2);

    const replacement = await publishIndexVersion(db, {
      ...scope,
      ingestionRunIds: [shippingRun.id],
    });
    expect(replacement.id).not.toBe(index.id);
    const result = await retriever.retrieve({ ...request, indexVersionId: replacement.id });
    expect(result.matches.map(({ filename }) => filename)).toEqual(["shipping.txt"]);
  });

  it("keeps pipeline version references after a source deletion and rejects new bindings", async () => {
    const scope = await createScope();
    const source = await upload(scope, "returns.txt", "Returns are accepted.");
    const run = await ingest(scope, source.documentVersionId);
    const index = await publishIndexVersion(database.db, { ...scope, ingestionRunIds: [run.id] });
    const pipelinesPath = `/projects/${scope.projectId}/pipelines`;
    const created = await postJson(pipelinesPath, { name: "Support" });
    expect(created.status).toBe(201);
    const { id: pipelineId } = await created.json();
    const versionsPath = `${pipelinesPath}/${pipelineId}/versions`;
    const body = { indexVersionId: index.id };
    const published = await postJson(versionsPath, body);
    expect(published.status).toBe(201);
    const version = await published.json();
    expect(version).toMatchObject(body);

    await deleteDocumentVersion(database.db, storageDirectory!, { ...scope, ...source });

    const rejected = await postJson(versionsPath, body);
    expect(rejected.status).toBe(409);
    await expect(rejected.json()).resolves.toMatchObject({
      error: { code: "INDEX_VERSION_UNAVAILABLE" },
    });
    const history = await fetch(`${database.baseUrl}${versionsPath}`);
    expect(history.status).toBe(200);
    await expect(history.json()).resolves.toEqual([version]);
  });

  it("persists model-specific runs and searches with the model selected by the index", async () => {
    const largeModel = "text-embedding-3-large";
    httpEmbeddingFetch.mockReset().mockImplementation(async (_request, init) => {
      const { input, model } = JSON.parse(String(init?.body)) as {
        input: string[];
        model: EmbeddingModel;
      };
      return embeddingResponse(
        input.length,
        model === largeModel ? embeddingVector(0, 1) : embeddingVector(1),
        model,
      );
    });
    const scope = await createScope();
    const returns = await upload(scope, "returns.txt", "Returns are accepted.");
    const shipping = await upload(scope, "shipping.txt", "Orders ship for free.");
    const projectPath = `/projects/${scope.projectId}`;
    const basePath = `${projectPath}/knowledge-bases/${scope.knowledgeBaseId}`;
    const returnsRuns = `${basePath}/documents/${returns.documentVersionId}/ingestion-runs`;
    const shippingRuns = `${basePath}/documents/${shipping.documentVersionId}/ingestion-runs`;

    const invalid = await postJson(returnsRuns, { embeddingModel: "unsupported" });
    expect(invalid.status).toBe(400);
    await expect(invalid.json()).resolves.toMatchObject({
      error: { code: "INVALID_INGESTION_OPTIONS" },
    });
    expect(httpEmbeddingFetch).not.toHaveBeenCalled();

    const baseline = await postJson(returnsRuns, {});
    const alternate = await postJson(returnsRuns, { embeddingModel: largeModel });
    const other = await postJson(shippingRuns, { sizeTokens: 8191, overlapTokens: 0 });
    expect([baseline.status, alternate.status, other.status]).toEqual([201, 201, 201]);
    const baselineRun = await baseline.json();
    const largeRun = await alternate.json();
    const shippingRun = await other.json();
    expect(baselineRun).toMatchObject({
      status: "ready",
      embeddingModel: embeddingSettings.model,
      reused: false,
    });
    expect(largeRun).toMatchObject({ status: "ready", embeddingModel: largeModel, reused: false });
    expect(shippingRun).toMatchObject({ status: "ready", sizeTokens: 8191, overlapTokens: 0 });
    await expect((await fetch(database.baseUrl + returnsRuns)).json()).resolves.toMatchObject({
      runs: expect.arrayContaining([
        expect.objectContaining({ id: baselineRun.id, embeddingModel: embeddingSettings.model }),
        expect.objectContaining({ id: largeRun.id, embeddingModel: largeModel }),
      ]),
    });
    const chunks = await database.db
      .select({
        embeddingModel: documentChunks.embeddingModel,
        embedding: documentChunks.embedding,
      })
      .from(documentChunks)
      .where(eq(documentChunks.documentVersionId, returns.documentVersionId));
    expect(chunks).toHaveLength(2);
    expect(chunks).toEqual(
      expect.arrayContaining([
        { embeddingModel: embeddingSettings.model, embedding: embeddingVector(1) },
        { embeddingModel: largeModel, embedding: embeddingVector(0, 1) },
      ]),
    );
    const retry = await postJson(returnsRuns, {
      embeddingModel: largeModel,
      sizeTokens: 400,
      overlapTokens: 80,
    });
    expect(retry.status).toBe(201);
    await expect(retry.json()).resolves.toMatchObject({ status: "ready", reused: true });
    expect(httpEmbeddingFetch).toHaveBeenCalledTimes(3);

    const indexPath = basePath + "/index-versions";
    const mixed = await postJson(indexPath, { ingestionRunIds: [largeRun.id, shippingRun.id] });
    expect(mixed.status).toBe(409);
    await expect(mixed.json()).resolves.toMatchObject({
      error: { code: "INDEX_EMBEDDING_MISMATCH" },
    });
    const largeIndexResponse = await postJson(indexPath, { ingestionRunIds: [largeRun.id] });
    const smallIndexResponse = await postJson(indexPath, {
      ingestionRunIds: [baselineRun.id, shippingRun.id],
    });
    expect([largeIndexResponse.status, smallIndexResponse.status]).toEqual([201, 201]);
    const largeIndex = await largeIndexResponse.json();
    const smallIndex = await smallIndexResponse.json();
    expect(largeIndex).toMatchObject({ embeddingModel: largeModel, dimensions: 1536 });
    expect(smallIndex).toMatchObject({ embeddingModel: embeddingSettings.model, dimensions: 1536 });

    const pipelinesPath = projectPath + "/pipelines";
    const pipelineResponse = await postJson(pipelinesPath, { name: "Support" });
    expect(pipelineResponse.status).toBe(201);
    const pipeline = await pipelineResponse.json();
    const version = await postJson(`${pipelinesPath}/${pipeline.id}/versions`, {
      indexVersionId: largeIndex.indexVersionId,
    });
    expect(version.status).toBe(201);
    await expect(version.json()).resolves.toMatchObject({
      configuration: { embedding: { model: largeModel, dimensions: 1536 } },
    });

    const query = "Can I return this?";
    const search = await postJson(projectPath + "/retrieval/search", {
      indexVersionId: largeIndex.indexVersionId,
      query,
    });
    expect(search.status).toBe(200);
    await expect(search.json()).resolves.toMatchObject({
      matches: [{ filename: "returns.txt", similarity: 1 }],
    });
    const requests = httpEmbeddingFetch.mock.calls.map(([, init]) =>
      JSON.parse(String(init?.body)),
    );
    expect(requests.map(({ model, dimensions }) => [model, dimensions])).toEqual([
      [embeddingSettings.model, 1536],
      [largeModel, 1536],
      [embeddingSettings.model, 1536],
      [largeModel, 1536],
    ]);
    expect(requests.at(-1).input).toEqual([query]);
  });

  it("publishes an index and returns ranked chunks through the standalone HTTP endpoint", async () => {
    httpEmbeddingFetch.mockReset().mockImplementation(async () => embeddingResponse(1));
    const scope = await createScope();
    const projectPath = `/projects/${scope.projectId}`;
    const indexPath = `${projectPath}/knowledge-bases/${scope.knowledgeBaseId}/index-versions`;
    const searchPath = `${projectPath}/retrieval/search`;
    const source = await upload(
      scope,
      "returns.txt",
      "Return unopened items within thirty days and keep your original receipt for verification.",
    );
    const run = await ingest(scope, source.documentVersionId, {
      chunking: { sizeTokens: 3, overlapTokens: 1 },
    });
    expect(run.chunkCount).toBeGreaterThan(5);

    const candidates = await fetch(database.baseUrl + indexPath + "/candidates");
    expect(candidates.status).toBe(200);
    await expect(candidates.json()).resolves.toEqual([
      {
        ingestionRunId: run.id,
        documentId: source.documentId,
        filename: "returns.txt",
        version: 1,
        embeddingModel: embeddingSettings.model,
        sizeTokens: 3,
        overlapTokens: 1,
        startedAt: expect.any(String),
      },
    ]);

    const response = await postJson(indexPath, { ingestionRunIds: [run.id] });
    expect(response.status).toBe(201);
    const index = await response.json();
    expect(index).toEqual({
      indexVersionId: expect.any(String),
      knowledgeBaseId: scope.knowledgeBaseId,
      embeddingModel: embeddingSettings.model,
      dimensions: embeddingSettings.dimensions,
      createdAt: expect.any(String),
      reused: false,
    });
    const repeated = await postJson(indexPath, { ingestionRunIds: [run.id] });
    expect(repeated.status).toBe(200);
    await expect(repeated.json()).resolves.toEqual({ ...index, reused: true });
    expect(httpEmbeddingFetch).not.toHaveBeenCalled();

    const indexes = await fetch(database.baseUrl + indexPath);
    expect(indexes.status).toBe(200);
    await expect(indexes.json()).resolves.toEqual([
      {
        indexVersionId: index.indexVersionId,
        createdAt: index.createdAt,
        embeddingModel: embeddingSettings.model,
        dimensions: embeddingSettings.dimensions,
        unavailable: false,
        members: [
          {
            ingestionRunId: run.id,
            filename: "returns.txt",
            version: 1,
            sizeTokens: 3,
            overlapTokens: 1,
          },
        ],
      },
    ]);

    const request = { indexVersionId: index.indexVersionId, query: "What is the return window?" };
    const search = await postJson(searchPath, request);
    expect(search.status).toBe(200);
    expect(search.headers.get("cache-control")).toBe("no-store");
    const result = await search.json();
    expect(result).toEqual({ indexVersionId: index.indexVersionId, matches: expect.any(Array) });
    expect(result.matches).toHaveLength(5);
    expect(result.matches[0]).toMatchObject({
      filename: "returns.txt",
      documentVersionId: source.documentVersionId,
      similarity: 1,
      content: expect.any(String),
      startByte: expect.any(Number),
    });

    const limited = await postJson(searchPath, { ...request, topK: 2, minSimilarity: 1 });
    expect(limited.status).toBe(200);
    await expect(limited.json()).resolves.toEqual({
      ...result,
      matches: result.matches.slice(0, 2),
    });
    expect(httpEmbeddingFetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(httpEmbeddingFetch.mock.calls[0][1]?.body))).toMatchObject({
      input: [request.query],
      model: embeddingSettings.model,
    });
  });

  it("ranks known vectors over HTTP with inclusive filtering and exact index membership", async () => {
    httpEmbeddingFetch.mockReset().mockImplementation(async () => embeddingResponse(1));
    const scope = await createScope();
    const { db } = database;
    const returnsText = "Return unopened items within thirty days.";
    const returns = await upload(scope, "returns.txt", returnsText);
    const shipping = await upload(scope, "shipping.txt", "Orders ship for free.");
    const warranty = await upload(scope, "warranty.txt", "Warranties cover manufacturing defects.");

    const returnsRun = await ingest(scope, returns.documentVersionId, {
      embedding: embeddingVector(3, 4),
    });
    const shippingRun = await ingest(scope, shipping.documentVersionId, {
      embedding: embeddingVector(0, 2),
    });
    const warrantyRun = await ingest(scope, warranty.documentVersionId, {
      embedding: embeddingVector(-1),
    });
    const alternateRun = await ingest(scope, returns.documentVersionId, {
      chunking: { sizeTokens: 100, overlapTokens: 2 },
      embedding: embeddingVector(1),
    });
    const index = await publishIndexVersion(db, {
      ...scope,
      ingestionRunIds: [warrantyRun.id, shippingRun.id, returnsRun.id],
    });
    const alternateIndex = await publishIndexVersion(db, {
      ...scope,
      ingestionRunIds: [alternateRun.id],
    });

    const path = `/projects/${scope.projectId}/retrieval/search`;
    const query = "What is the return window?";
    const request = { indexVersionId: index.id, query, topK: 5 };
    const full = await postJson(path, request);
    expect(full.status).toBe(200);
    const ranked = await full.json();
    expect(ranked).toEqual({
      indexVersionId: index.id,
      matches: [
        expect.objectContaining({
          documentVersionId: returns.documentVersionId,
          filename: "returns.txt",
          content: returnsText,
          similarity: expect.closeTo(0.6, 8),
        }),
        expect.objectContaining({ documentVersionId: shipping.documentVersionId, similarity: 0 }),
        expect.objectContaining({ documentVersionId: warranty.documentVersionId, similarity: -1 }),
      ],
    });

    const filtered = await postJson(path, { ...request, minSimilarity: 0 });
    expect(filtered.status).toBe(200);
    await expect(filtered.json()).resolves.toEqual({
      ...ranked,
      matches: ranked.matches.slice(0, 2),
    });
    const limited = await postJson(path, { ...request, topK: 1, minSimilarity: 0 });
    expect(limited.status).toBe(200);
    await expect(limited.json()).resolves.toEqual({
      ...ranked,
      matches: ranked.matches.slice(0, 1),
    });
    const empty = await postJson(path, { ...request, minSimilarity: 0.8 });
    expect(empty.status).toBe(200);
    await expect(empty.json()).resolves.toEqual({ indexVersionId: index.id, matches: [] });

    const comparison = await postJson(path, {
      ...request,
      indexVersionId: alternateIndex.id,
      minSimilarity: 0.8,
    });
    expect(comparison.status).toBe(200);
    const alternate = await comparison.json();
    expect(alternate).toEqual({
      indexVersionId: alternateIndex.id,
      matches: [
        expect.objectContaining({ documentVersionId: returns.documentVersionId, similarity: 1 }),
      ],
    });
    expect(alternate.matches[0].chunkId).not.toBe(ranked.matches[0].chunkId);
    expect(httpEmbeddingFetch).toHaveBeenCalledTimes(5);
  });

  it("rejects invalid and out-of-project HTTP searches before embedding", async () => {
    httpEmbeddingFetch.mockClear();
    const scope = await createScope();
    const other = await createScope();
    const source = await upload(scope, "shipping.txt", "Orders ship free.");
    const run = await ingest(scope, source.documentVersionId);
    const index = await publishIndexVersion(database.db, { ...scope, ingestionRunIds: [run.id] });
    const path = `/projects/${scope.projectId}/retrieval/search`;
    const request = { indexVersionId: index.id, query: "Shipping?" };

    const textBody = await fetch(database.baseUrl + path, { method: "POST", body: "Shipping?" });
    expect(textBody.status).toBe(415);
    for (const body of [
      { ...request, topK: 51 },
      { ...request, minSimilarity: 1.1 },
      { ...request, query: "  " },
    ]) {
      const response = await postJson(path, body);
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: "INVALID_RETRIEVAL_SEARCH" },
      });
    }
    const foreign = await postJson(`/projects/${other.projectId}/retrieval/search`, request);
    expect(foreign.status).toBe(404);
    await expect(foreign.json()).resolves.toMatchObject({
      error: { code: "INDEX_VERSION_NOT_FOUND" },
    });

    await deleteDocumentVersion(database.db, storageDirectory!, { ...scope, ...source });
    const unavailable = await postJson(path, request);
    expect(unavailable.status).toBe(409);
    await expect(unavailable.json()).resolves.toMatchObject({
      error: { code: "INDEX_VERSION_UNAVAILABLE" },
    });
    expect(httpEmbeddingFetch).not.toHaveBeenCalled();

    const indexPath = `/projects/${scope.projectId}/knowledge-bases/${scope.knowledgeBaseId}/index-versions`;
    const indexes = await fetch(database.baseUrl + indexPath);
    await expect(indexes.json()).resolves.toMatchObject([
      { indexVersionId: index.id, unavailable: true },
    ]);
    const candidates = await fetch(database.baseUrl + indexPath + "/candidates");
    await expect(candidates.json()).resolves.toEqual([]);
    const foreignIndexPath = indexPath.replace(scope.projectId, other.projectId);
    expect((await fetch(database.baseUrl + foreignIndexPath)).status).toBe(404);
    expect((await fetch(database.baseUrl + foreignIndexPath + "/candidates")).status).toBe(404);
  });
});
