import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cosineDistance, eq } from "drizzle-orm";
import OpenAI from "openai";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startDatabaseTestServer } from "../../../test/database-server.ts";
import {
  documentChunks,
  documents,
  documentVersions,
  knowledgeBases,
  projects,
} from "../../db/schema.ts";
import {
  chunkDocumentVersion,
  embedDocumentVersion,
  extractDocumentVersionText,
  persistDocumentVersionChunks,
} from "./service.ts";

function documentForm(filename: string, contents: BlobPart = "Example policy", field = "file") {
  const form = new FormData();
  form.append(field, new Blob([contents]), filename);
  return form;
}

function embeddingVector(index: number) {
  return Array.from({ length: 1536 }, (_, dimension) => (dimension === index ? 1 : 0));
}

function mockChunkEmbeddings() {
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (_request, options) => {
    const { input } = JSON.parse(String(options?.body)) as { input: string[] };
    return Response.json({
      model: "text-embedding-3-small",
      usage: { prompt_tokens: input.length },
      data: input.map((_, index) => ({ index, embedding: embeddingVector(index) })).reverse(),
    });
  });
  return { fetch, client: new OpenAI({ apiKey: "test-key", fetch }) };
}

describe("project-scoped document uploads", () => {
  let database: Awaited<ReturnType<typeof startDatabaseTestServer>>;
  let projectId: string;
  let otherProjectId: string;
  let knowledgeBaseId: string;
  let temporaryDirectory: string | undefined;
  let storageDirectory: string;

  beforeAll(async () => {
    temporaryDirectory = await mkdtemp(join(tmpdir(), "rag-lab-documents-"));
    storageDirectory = join(temporaryDirectory, "documents");
    database = await startDatabaseTestServer(storageDirectory);
    const [project, otherProject] = await database.db
      .insert(projects)
      .values([{ name: "Owner" }, { name: "Other project" }])
      .returning();
    projectId = project.id;
    otherProjectId = otherProject.id;
    const [knowledgeBase] = await database.db
      .insert(knowledgeBases)
      .values({ projectId, name: "Policies" })
      .returning();
    knowledgeBaseId = knowledgeBase.id;
  });

  afterAll(async () => {
    try {
      await database?.close();
    } finally {
      if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true });
    }
  });

  function upload(
    body: BodyInit,
    project = projectId,
    knowledgeBase = knowledgeBaseId,
    headers?: HeadersInit,
  ) {
    return fetch(
      `${database.baseUrl}/projects/${project}/knowledge-bases/${knowledgeBase}/documents`,
      {
        method: "POST",
        body,
        headers,
      },
    );
  }

  async function expectError(response: Response, status: number, code: string) {
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toMatchObject({ error: { code } });
  }

  it.each([
    {
      filename: "policy.txt",
      mediaType: "text/plain",
      text: "Olá\r\nReturns policy\rOpen Monday\n",
      normalized: "Olá\nReturns policy\nOpen Monday\n",
    },
    {
      filename: "policy.MD",
      mediaType: "text/markdown",
      text: "\uFEFF# Olá\r\n\r\n    Indented code\r\n\r\nHard break  \r\nNext line\r\n",
      normalized: "# Olá\n\n    Indented code\n\nHard break  \nNext line\n",
    },
  ])(
    "extracts normalized text from $filename without rewriting it",
    async ({ filename, mediaType, text, normalized }) => {
      const response = await upload(documentForm(filename, text));
      expect(response.status).toBe(201);
      const receipt = await response.json();
      expect(receipt).toEqual({
        documentId: expect.any(String),
        documentVersionId: expect.any(String),
        version: 1,
        filename,
        mediaType,
        sizeBytes: Buffer.byteLength(text),
        stored: true,
      });

      const [document] = await database.db
        .select()
        .from(documents)
        .where(eq(documents.id, receipt.documentId));
      expect(document).toMatchObject({ knowledgeBaseId });
      const [version] = await database.db
        .select()
        .from(documentVersions)
        .where(eq(documentVersions.id, receipt.documentVersionId));
      expect(version).toMatchObject({
        documentId: document.id,
        version: 1,
        filename,
        mediaType,
        sizeBytes: Buffer.byteLength(text),
      });
      expect(version.storageKey).toMatch(/^[\da-f-]{36}$/i);
      await expect(
        extractDocumentVersionText(
          database.db,
          storageDirectory,
          projectId,
          knowledgeBaseId,
          version.id,
        ),
      ).resolves.toBe(normalized);
      await expect(readFile(join(storageDirectory, version.storageKey))).resolves.toEqual(
        Buffer.from(text),
      );
    },
  );

  it("only extracts a version within its project and knowledge base", async () => {
    const response = await upload(documentForm("policy.md"));
    expect(response.status).toBe(201);
    const { documentVersionId } = await response.json();

    await expect(
      extractDocumentVersionText(
        database.db,
        storageDirectory,
        otherProjectId,
        knowledgeBaseId,
        documentVersionId,
      ),
    ).resolves.toBeUndefined();
    await expect(
      extractDocumentVersionText(
        database.db,
        storageDirectory,
        projectId,
        randomUUID(),
        documentVersionId,
      ),
    ).resolves.toBeUndefined();
    await expect(
      extractDocumentVersionText(
        database.db,
        storageDirectory,
        projectId,
        knowledgeBaseId,
        randomUUID(),
      ),
    ).resolves.toBeUndefined();
  });

  it("chunks a stored document version using normalized text and keeps its source ID", async () => {
    const text = "\uFEFFPolicy\r\n" + " details".repeat(450);
    const response = await upload(documentForm("policy.md", text));
    expect(response.status).toBe(201);
    const { documentVersionId } = await response.json();

    const result = await chunkDocumentVersion(
      database.db,
      storageDirectory,
      projectId,
      knowledgeBaseId,
      documentVersionId,
    );
    expect(result?.documentVersionId).toBe(documentVersionId);
    expect(result?.chunks).toHaveLength(2);
    expect(result?.chunks[0].content).toMatch(/^Policy\n/);
    expect(result?.chunks[1].startToken).toBe(320);
    expect(result?.chunks[1].endByte).toBe(Buffer.byteLength("Policy\n" + " details".repeat(450)));

    const custom = await chunkDocumentVersion(
      database.db,
      storageDirectory,
      projectId,
      knowledgeBaseId,
      documentVersionId,
      { sizeTokens: 150, overlapTokens: 30 },
    );
    expect(custom?.documentVersionId).toBe(documentVersionId);
    expect(custom?.chunks.map(({ startToken }) => startToken)).toEqual([0, 120, 240, 360]);
    expect(custom?.chunks.every(({ tokenCount }) => tokenCount <= 150)).toBe(true);
    expect(custom?.chunks.at(-1)?.endByte).toBe(result?.chunks.at(-1)?.endByte);

    await expect(
      chunkDocumentVersion(
        database.db,
        storageDirectory,
        otherProjectId,
        knowledgeBaseId,
        documentVersionId,
      ),
    ).resolves.toBeUndefined();
  });

  it("accepts a file at the 1 MiB boundary", async () => {
    const response = await upload(documentForm("policy.txt", "a".repeat(1024 * 1024)));
    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({ sizeBytes: 1024 * 1024 });
  });

  it("embeds normalized chunks only for the owning project", async () => {
    const uploadResponse = await upload(documentForm("policy.md", "\uFEFFPolicy\r\n details"));
    expect(uploadResponse.status).toBe(201);
    const { documentVersionId } = await uploadResponse.json();
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (_request, options) => {
      expect(JSON.parse(String(options?.body))).toMatchObject({ input: ["Policy\n", " details"] });
      return Response.json({
        model: "text-embedding-3-small",
        usage: { prompt_tokens: 3 },
        data: [
          { index: 1, embedding: Array<number>(1536).fill(2) },
          { index: 0, embedding: Array<number>(1536).fill(1) },
        ],
      });
    });
    const options = {
      chunking: { sizeTokens: 2, overlapTokens: 0 },
      client: new OpenAI({ apiKey: "test-key", fetch }),
    };

    await expect(
      embedDocumentVersion(
        database.db,
        storageDirectory,
        otherProjectId,
        knowledgeBaseId,
        documentVersionId,
        options,
      ),
    ).resolves.toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();

    const embedded = await embedDocumentVersion(
      database.db,
      storageDirectory,
      projectId,
      knowledgeBaseId,
      documentVersionId,
      options,
    );
    expect(embedded).toMatchObject({ documentVersionId, inputTokens: 3 });
    expect(
      embedded?.chunks.map(({ startByte, endByte, embedding }) => [
        startByte,
        endByte,
        embedding[0],
      ]),
    ).toEqual([
      [0, 7, 1],
      [7, 15, 2],
    ]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("persists searchable vectors with offsets and keeps different settings separate", async () => {
    const uploaded = await upload(documentForm("policy.md", "\uFEFFPolicy\r\n details"));
    expect(uploaded.status).toBe(201);
    const { documentVersionId } = await uploaded.json();
    const { fetch, client } = mockChunkEmbeddings();
    const chunking = { sizeTokens: 2, overlapTokens: 0 };
    const scope = [
      database.db,
      storageDirectory,
      projectId,
      knowledgeBaseId,
      documentVersionId,
    ] as const;

    await expect(
      persistDocumentVersionChunks(
        database.db,
        storageDirectory,
        otherProjectId,
        knowledgeBaseId,
        documentVersionId,
        { client },
      ),
    ).resolves.toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
    await expect(persistDocumentVersionChunks(...scope, { chunking, client })).resolves.toEqual({
      documentVersionId,
      chunkCount: 2,
      reused: false,
    });

    const rows = await database.db
      .select()
      .from(documentChunks)
      .where(eq(documentChunks.documentVersionId, documentVersionId))
      .orderBy(cosineDistance(documentChunks.embedding, embeddingVector(1)));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      documentVersionId,
      position: 1,
      content: " details",
      startByte: 7,
      endByte: 15,
      startToken: 2,
      endToken: 3,
      tokenCount: 1,
      sizeTokens: 2,
      overlapTokens: 0,
      embeddingModel: "text-embedding-3-small",
    });
    expect(rows[0].embedding).toEqual(embeddingVector(1));

    await expect(
      persistDocumentVersionChunks(...scope, { chunking, client }),
    ).resolves.toMatchObject({ reused: true, chunkCount: 2 });
    expect(fetch).toHaveBeenCalledTimes(1);
    await expect(persistDocumentVersionChunks(...scope, { client })).resolves.toMatchObject({
      reused: false,
      chunkCount: 1,
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(
      await database.db.$count(
        documentChunks,
        eq(documentChunks.documentVersionId, documentVersionId),
      ),
    ).toBe(3);
  });

  it("keeps one complete chunk set when concurrent calls persist the same settings", async () => {
    const uploaded = await upload(documentForm("policy.md", "Policy\n details"));
    expect(uploaded.status).toBe(201);
    const { documentVersionId } = await uploaded.json();
    const { client } = mockChunkEmbeddings();
    const persist = () =>
      persistDocumentVersionChunks(
        database.db,
        storageDirectory,
        projectId,
        knowledgeBaseId,
        documentVersionId,
        {
          chunking: { sizeTokens: 2, overlapTokens: 0 },
          client,
        },
      );

    const results = await Promise.all([persist(), persist()]);
    expect(results).toEqual(
      expect.arrayContaining([
        { documentVersionId, chunkCount: 2, reused: false },
        { documentVersionId, chunkCount: 2, reused: true },
      ]),
    );
    expect(
      await database.db.$count(
        documentChunks,
        eq(documentChunks.documentVersionId, documentVersionId),
      ),
    ).toBe(2);
  });

  it("leaves no chunk rows when embedding fails", async () => {
    const uploaded = await upload(documentForm("policy.txt"));
    expect(uploaded.status).toBe(201);
    const { documentVersionId } = await uploaded.json();
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(new Response(null, { status: 503 }));
    const client = new OpenAI({ apiKey: "test-key", fetch });
    await expect(
      persistDocumentVersionChunks(
        database.db,
        storageDirectory,
        projectId,
        knowledgeBaseId,
        documentVersionId,
        { client },
      ),
    ).rejects.toThrow("OpenAI embedding request failed.");
    expect(
      await database.db.$count(
        documentChunks,
        eq(documentChunks.documentVersionId, documentVersionId),
      ),
    ).toBe(0);
  });

  it("rejects a file above the 1 MiB boundary", async () => {
    await expectError(
      await upload(documentForm("policy.txt", "a".repeat(1024 * 1024 + 1))),
      413,
      "DOCUMENT_TOO_LARGE",
    );
  });

  it.each([
    { kind: "invalid UTF-8", filename: "policy.txt", contents: Uint8Array.of(0x61, 0xc3, 0x28) },
    { kind: "null bytes", filename: "policy.md", contents: "policy\u0000text" },
    { kind: "only whitespace", filename: "policy.txt", contents: " \t\r\n\u00a0" },
    { kind: "only a UTF-8 BOM", filename: "policy.md", contents: "\uFEFF" },
  ])("rejects documents with $kind before saving them", async ({ filename, contents }) => {
    await mkdir(storageDirectory, { recursive: true });
    const files = (await readdir(storageDirectory)).sort();
    const documentCount = await database.db.$count(documents);
    const versionCount = await database.db.$count(documentVersions);

    await expectError(
      await upload(documentForm(filename, contents)),
      422,
      "INVALID_DOCUMENT_CONTENT",
    );

    expect((await readdir(storageDirectory)).sort()).toEqual(files);
    expect(await database.db.$count(documents)).toBe(documentCount);
    expect(await database.db.$count(documentVersions)).toBe(versionCount);
  });

  it.each([new FormData(), documentForm("empty.md", "")])(
    "rejects a missing or empty file",
    async (form) => {
      await expectError(await upload(form), 400, "DOCUMENT_FILE_REQUIRED");
    },
  );

  it("rejects extra files, wrong field names, and extra text fields", async () => {
    const twoFiles = documentForm("policy.txt");
    twoFiles.append("file", new Blob(["Extra file"]), "extra.md");
    const extraField = documentForm("policy.txt");
    extraField.append("description", "Extra field");

    for (const form of [twoFiles, documentForm("policy.txt", "Policy", "document"), extraField]) {
      await expectError(await upload(form), 400, "INVALID_DOCUMENT_UPLOAD");
    }
  });

  it("rejects unsupported extensions, non-multipart requests, and malformed multipart", async () => {
    await expectError(await upload(documentForm("policy.pdf")), 415, "UNSUPPORTED_DOCUMENT_TYPE");
    await expectError(await upload("raw policy"), 415, "INVALID_UPLOAD_CONTENT_TYPE");
    const malformed = await upload("broken multipart", projectId, knowledgeBaseId, {
      "Content-Type": "multipart/form-data; boundary=example",
    });
    await expectError(malformed, 400, "INVALID_DOCUMENT_UPLOAD");
  });

  it("validates both route IDs", async () => {
    await expectError(
      await upload(documentForm("policy.md"), "invalid"),
      400,
      "INVALID_PROJECT_ID",
    );
    await expectError(
      await upload(documentForm("policy.md"), projectId, "invalid"),
      400,
      "INVALID_KNOWLEDGE_BASE_ID",
    );
  });

  it("rejects uploads to a missing or differently scoped knowledge base", async () => {
    await expectError(
      await upload(documentForm("policy.md"), projectId, randomUUID()),
      404,
      "KNOWLEDGE_BASE_NOT_FOUND",
    );
    await expectError(
      await upload(documentForm("policy.md"), otherProjectId),
      404,
      "KNOWLEDGE_BASE_NOT_FOUND",
    );
  });

  it("rolls back both records when the storage directory is unavailable", async () => {
    const documentCount = await database.db.$count(documents);
    const versionCount = await database.db.$count(documentVersions);
    await mkdir(storageDirectory, { recursive: true });
    const movedDirectory = `${storageDirectory}-backup`;
    await rename(storageDirectory, movedDirectory);
    try {
      await writeFile(storageDirectory, "Occupied", { flag: "wx" });
      await expectError(await upload(documentForm("policy.md")), 500, "INTERNAL_SERVER_ERROR");
      expect(await database.db.$count(documents)).toBe(documentCount);
      expect(await database.db.$count(documentVersions)).toBe(versionCount);
    } finally {
      await rm(storageDirectory, { force: true });
      await rename(movedDirectory, storageDirectory);
    }
  });

  it("blocks deleting a project or knowledge base with stored originals", async () => {
    const response = await upload(documentForm("policy.md"));
    expect(response.status).toBe(201);
    const receipt = await response.json();
    const projectUrl = `${database.baseUrl}/projects/${projectId}`;
    for (const url of [`${projectUrl}/knowledge-bases/${knowledgeBaseId}`, projectUrl]) {
      await expectError(await fetch(url, { method: "DELETE" }), 409, "DOCUMENTS_PRESENT");
    }
    const [version] = await database.db
      .select()
      .from(documentVersions)
      .where(eq(documentVersions.id, receipt.documentVersionId));
    await expect(readFile(join(storageDirectory, version.storageKey), "utf8")).resolves.toBe(
      "Example policy",
    );
  });
});
