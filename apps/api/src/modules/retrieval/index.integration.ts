import { EventEmitter, once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import OpenAI from "openai";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startDatabaseTestServer } from "../../../test/database-server.ts";
import { embeddingSettings } from "../../ai/embeddings.ts";
import { indexVersionMembers, knowledgeBases, projects } from "../../db/schema.ts";
import type { ChunkingOptions } from "../documents/chunking.ts";
import { deleteDocumentVersion } from "../documents/deletion.service.ts";
import { runDocumentIngestion } from "../documents/ingestion.service.ts";
import { uploadDocument } from "../documents/upload.service.ts";
import { createRetriever, publishIndexVersion } from "./service.ts";

function embeddingResponse(count: number) {
  const vector = Array<number>(embeddingSettings.dimensions).fill(0);
  vector[0] = 1;
  return Response.json({
    model: embeddingSettings.model,
    usage: { prompt_tokens: count },
    data: Array.from({ length: count }, (_, index) => ({ index, embedding: vector })),
  });
}

describe("project-scoped index versions", () => {
  let database: Awaited<ReturnType<typeof startDatabaseTestServer>>;
  let storageDirectory: string | undefined;

  beforeAll(async () => {
    storageDirectory = await mkdtemp(join(tmpdir(), "rag-lab-indexes-"));
    database = await startDatabaseTestServer(storageDirectory);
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
    chunking?: ChunkingOptions,
  ) {
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (_request, options) => {
      const { input } = JSON.parse(String(options?.body)) as { input: string[] };
      return embeddingResponse(input.length);
    });
    const client = new OpenAI({ apiKey: "test-key", fetch });
    const result = await runDocumentIngestion(
      database.db,
      storageDirectory!,
      scope.projectId,
      scope.knowledgeBaseId,
      documentVersionId,
      { client, chunking },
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
      sizeTokens: 3,
      overlapTokens: 1,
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

    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementation(async () => embeddingResponse(1));
    const retriever = createRetriever(db, new OpenAI({ apiKey: "test-key", fetch }));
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
    expect(fetch).toHaveBeenCalledTimes(2);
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
});
