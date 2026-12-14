import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cosineDistance, eq, sql } from "drizzle-orm";
import OpenAI from "openai";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDatabaseTestServer } from "../../../test/database-server.ts";
import {
  documentChunks,
  documentIngestionRuns,
  documents,
  documentVersions,
  knowledgeBases,
  projects,
} from "../../db/schema.ts";
import {
  embedDocumentVersion,
  persistDocumentVersionChunks,
  runDocumentIngestion,
} from "./ingestion.service.ts";
import { chunkDocumentVersion, extractDocumentVersionText } from "./service.ts";
import { writeOriginalDocument } from "./storage.ts";

function documentForm(filename: string, contents: BlobPart = "Example policy", field = "file") {
  const form = new FormData();
  form.append(field, new Blob([contents]), filename);
  return form;
}

function pdfFixture(pageStreams: string[]) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${pageStreams.length} /Kids [${pageStreams.map((_, index) => `${5 + 2 * index} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /ASCIIHexDecode /Length 3 >>\nstream\n00>\nendstream",
    ...pageStreams.flatMap((stream, index) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 3 0 R >> /XObject << /Im0 4 0 R >> >> /Contents ${6 + 2 * index} 0 R >>`,
      `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    ]),
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = Buffer.byteLength(pdf);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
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
  });

  beforeEach(async () => {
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

  function ingestionUrl(versionId: string, project = projectId) {
    return `${database.baseUrl}/projects/${project}/knowledge-bases/${knowledgeBaseId}/documents/${versionId}/ingestion-runs`;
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
        duplicate: false,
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

  it("stores original PDF bytes and indexes the same text shown in the inspector", async () => {
    const original = pdfFixture([
      "BT /F1 12 Tf 20 250 Td (Returns within 30 days.) Tj ET",
      "BT /F1 12 Tf 20 250 Td (Keep your receipt.) Tj ET",
    ]);
    const response = await upload(documentForm("policy.PDF", original));
    expect(response.status).toBe(201);
    const { documentVersionId, mediaType } = await response.json();
    expect(mediaType).toBe("application/pdf");
    const [version] = await database.db
      .select()
      .from(documentVersions)
      .where(eq(documentVersions.id, documentVersionId));
    await expect(readFile(join(storageDirectory, version.storageKey))).resolves.toEqual(
      Buffer.from(original),
    );

    const url = ingestionUrl(documentVersionId);
    const contentUrl = url.replace(/ingestion-runs$/, "content");
    const expectedText = "Returns within 30 days.\n\nKeep your receipt.";
    const inspection = await fetch(contentUrl);
    expect(inspection.status).toBe(200);
    await expect(inspection.json()).resolves.toEqual({ text: expectedText });

    const { client, fetch: embeddingsFetch } = mockChunkEmbeddings();
    const result = await runDocumentIngestion(
      database.db,
      storageDirectory,
      projectId,
      knowledgeBaseId,
      documentVersionId,
      { client },
    );
    expect(result?.run).toMatchObject({
      status: "ready",
      chunkCount: 1,
      processingVersion: "pdfjs-lf-cl100k-fixed-v1",
    });
    expect(JSON.parse(String(embeddingsFetch.mock.calls[0][1]?.body)).input).toEqual([
      expectedText,
    ]);
    const chunks = await fetch(`${url}/${result?.run.id}/chunks`);
    expect(chunks.status).toBe(200);
    await expect(chunks.json()).resolves.toMatchObject({
      total: 1,
      chunks: [{ content: expectedText, startByte: 0, endByte: Buffer.byteLength(expectedText) }],
    });
  });

  it("rejects malformed, image-only, and over-limit PDFs before creating records or files", async () => {
    const files = await readdir(storageDirectory).catch(() => []);
    const tooManyPages = Array.from({ length: 101 }, () => "");
    await expectError(await upload(documentForm("broken.pdf", "%PDF-1.4\n")), 422, "INVALID_PDF");
    await expectError(
      await upload(documentForm("scan.pdf", pdfFixture(["q 100 0 0 100 20 20 cm /Im0 Do Q"]))),
      422,
      "PDF_TEXT_REQUIRED",
    );
    await expectError(
      await upload(documentForm("long.pdf", pdfFixture(tooManyPages))),
      422,
      "PDF_EXTRACTION_LIMIT",
    );
    await expect(
      database.db.$count(documents, eq(documents.knowledgeBaseId, knowledgeBaseId)),
    ).resolves.toBe(0);
    expect(await readdir(storageDirectory).catch(() => [])).toEqual(files);
  });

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

  it("inspects the original and paged chunks for the selected ready run only", async () => {
    const original = "\uFEFFpolicy\r\n" + " text".repeat(35);
    const uploadResponse = await upload(documentForm("inspection.md", original));
    expect(uploadResponse.status).toBe(201);
    const { documentId, documentVersionId } = await uploadResponse.json();
    const path = ingestionUrl(documentVersionId);
    const contentUrl = path.replace("/ingestion-runs", "/content");
    await expect((await fetch(contentUrl)).json()).resolves.toEqual({ text: original });
    await expectError(
      await fetch(contentUrl.replace(projectId, otherProjectId)),
      404,
      "DOCUMENT_VERSION_NOT_FOUND",
    );

    const { client } = mockChunkEmbeddings();
    const scope = [
      database.db,
      storageDirectory,
      projectId,
      knowledgeBaseId,
      documentVersionId,
    ] as const;
    const small = await runDocumentIngestion(...scope, {
      client,
      chunking: { sizeTokens: 1, overlapTokens: 0 },
    });
    const large = await runDocumentIngestion(...scope, {
      client,
      chunking: { sizeTokens: 80, overlapTokens: 8 },
    });
    expect(small?.run).toMatchObject({ status: "ready", chunkCount: 37 });
    expect(large?.run).toMatchObject({ status: "ready", chunkCount: 1 });
    const smallChunks = path + "/" + small?.run.id + "/chunks";
    const largeChunks = path + "/" + large?.run.id + "/chunks";

    const response = await fetch(smallChunks);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const firstPage = await response.json();
    expect(firstPage).toMatchObject({ offset: 0, nextOffset: 25, total: 37 });
    expect(firstPage.chunks).toHaveLength(25);
    expect(firstPage.chunks[0]).toEqual({
      position: 0,
      content: "policy",
      tokenCount: 1,
      startByte: 0,
      endByte: 6,
      startToken: 0,
      endToken: 1,
    });
    const finalPage = await (await fetch(smallChunks + "?offset=25")).json();
    expect(finalPage).toMatchObject({ offset: 25, nextOffset: null, total: 37 });
    expect(finalPage.chunks).toHaveLength(12);
    expect(finalPage.chunks[0].position).toBe(25);
    const largePage = await (await fetch(largeChunks)).json();
    expect(largePage.chunks).toMatchObject([{ content: original.slice(1).replace("\r\n", "\n") }]);

    await expectError(await fetch(smallChunks + "?offset=-1"), 400, "INVALID_CHUNK_OFFSET");
    const other = await upload(documentForm("other.md"));
    const { documentVersionId: otherVersionId } = await other.json();
    await expectError(
      await fetch(smallChunks.replace(documentVersionId, otherVersionId)),
      404,
      "INGESTION_RUN_NOT_FOUND",
    );

    const documentPath = contentUrl.replace(documentVersionId + "/content", documentId);
    expect((await fetch(documentPath, { method: "DELETE" })).status).toBe(204);
    await expectError(await fetch(contentUrl), 404, "DOCUMENT_VERSION_NOT_FOUND");
    await expectError(await fetch(smallChunks), 404, "DOCUMENT_VERSION_NOT_FOUND");
  });

  it("lists document metadata and the latest ingestion status within the knowledge base", async () => {
    const first = await upload(documentForm("first.md", "First source"));
    const second = await upload(documentForm("second.txt", "Second source"));
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    const firstDocument = await first.json();
    const secondDocument = await second.json();
    const { client } = mockChunkEmbeddings();
    await persistDocumentVersionChunks(
      database.db,
      storageDirectory,
      projectId,
      knowledgeBaseId,
      firstDocument.documentVersionId,
      { client },
    );

    const base =
      database.baseUrl +
      "/projects/" +
      projectId +
      "/knowledge-bases/" +
      knowledgeBaseId +
      "/documents";
    await expectError(
      await fetch(base.replace(projectId, otherProjectId)),
      404,
      "KNOWLEDGE_BASE_NOT_FOUND",
    );
    const response = await fetch(base);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([
      {
        documentId: secondDocument.documentId,
        documentVersionId: secondDocument.documentVersionId,
        filename: "second.txt",
        mediaType: "text/plain",
        sizeBytes: 13,
        version: 1,
        createdAt: expect.any(String),
        deletedAt: null,
        latestRun: null,
      },
      {
        documentId: firstDocument.documentId,
        documentVersionId: firstDocument.documentVersionId,
        filename: "first.md",
        mediaType: "text/markdown",
        sizeBytes: 12,
        version: 1,
        createdAt: expect.any(String),
        deletedAt: null,
        latestRun: {
          status: "ready",
          stage: "complete",
          chunkCount: 1,
          failureReason: null,
          deadlineAt: expect.any(String),
        },
      },
    ]);
    expect((await fetch(base + "/" + secondDocument.documentId, { method: "DELETE" })).status).toBe(
      204,
    );
    await expect((await fetch(base)).json()).resolves.toMatchObject([
      { documentVersionId: firstDocument.documentVersionId },
    ]);
  });

  it("streams scoped invalidations after a document change commits", async () => {
    const path = `${database.baseUrl}/projects/${projectId}/knowledge-bases/${knowledgeBaseId}/documents`;
    await expectError(
      await fetch(path.replace(projectId, otherProjectId) + "/events"),
      404,
      "KNOWLEDGE_BASE_NOT_FOUND",
    );

    const controller = new AbortController();
    try {
      const response = await fetch(path + "/events", {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(3000)]),
      });
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toMatch(/^text\/event-stream/);
      if (!response.body) throw new Error("The event stream response has no body.");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const uploaded = await upload(documentForm("updates.md", "Policy update"));
      expect(uploaded.status).toBe(201);
      const { documentVersionId } = await uploaded.json();

      let messages = "";
      while (!messages.includes("event: documents-changed\ndata: {}\n\n")) {
        const { value, done } = await reader.read();
        if (done) throw new Error("The event stream ended before the notification arrived.");
        messages += decoder.decode(value, { stream: true });
      }
      await expect((await fetch(path)).json()).resolves.toMatchObject([{ documentVersionId }]);
    } finally {
      controller.abort();
    }
  });

  it("matches exact bytes within one knowledge base regardless of filename", async () => {
    const text = "Policy\r\nReturns accepted";
    const first = await upload(documentForm("policy.txt", text));
    expect(first.status).toBe(201);
    const original = await first.json();

    const repeated = await upload(documentForm("renamed.md", text));
    expect(repeated.status).toBe(200);
    await expect(repeated.json()).resolves.toEqual({ ...original, duplicate: true });

    const [version] = await database.db
      .select()
      .from(documentVersions)
      .where(eq(documentVersions.id, original.documentVersionId));
    expect(version.contentHash).toBe(createHash("sha256").update(text).digest("hex"));

    const different = await upload(documentForm("policy.txt", text.replace("\r\n", "\n")));
    expect(different.status).toBe(201);
    expect((await different.json()).documentId).not.toBe(original.documentId);

    const [otherBase] = await database.db
      .insert(knowledgeBases)
      .values({ projectId, name: "Another base" })
      .returning();
    const independent = await upload(documentForm("policy.txt", text), projectId, otherBase.id);
    expect(independent.status).toBe(201);
    expect((await independent.json()).documentId).not.toBe(original.documentId);
  });

  it("stores one document and one file when identical uploads run concurrently", async () => {
    await mkdir(storageDirectory, { recursive: true });
    const filesBefore = (await readdir(storageDirectory)).length;
    const responses = await Promise.all([
      upload(documentForm("first.txt", "Identical content")),
      upload(documentForm("second.txt", "Identical content")),
    ]);
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 201]);
    const [first, second] = await Promise.all(responses.map((response) => response.json()));
    expect(first.documentId).toBe(second.documentId);
    expect(first.documentVersionId).toBe(second.documentVersionId);
    expect(
      await database.db.$count(documents, eq(documents.knowledgeBaseId, knowledgeBaseId)),
    ).toBe(1);
    expect(
      await database.db.$count(documentVersions, eq(documentVersions.documentId, first.documentId)),
    ).toBe(1);
    expect(await readdir(storageDirectory)).toHaveLength(filesBefore + 1);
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
    const [failed] = await database.db
      .select()
      .from(documentIngestionRuns)
      .where(eq(documentIngestionRuns.documentVersionId, documentVersionId));
    expect(failed).toMatchObject({
      status: "failed",
      stage: "embedding",
      failureReason: "processing_failed",
      chunkCount: null,
      finishedAt: expect.any(Date),
    });
  });

  it("reports uploaded and runs ingestion through the request-bound routes", async () => {
    const uploaded = await upload(documentForm("policy.md"));
    const { documentVersionId } = await uploaded.json();
    const url = ingestionUrl(documentVersionId);
    const otherUrl = ingestionUrl(documentVersionId, otherProjectId);
    await expect((await fetch(url)).json()).resolves.toEqual({
      uploadStatus: "uploaded",
      runs: [],
    });
    await expectError(await fetch(otherUrl), 404, "DOCUMENT_VERSION_NOT_FOUND");
    await expectError(await fetch(otherUrl, { method: "POST" }), 404, "DOCUMENT_VERSION_NOT_FOUND");
    for (const body of [
      { sizeTokens: 0, overlapTokens: 0 },
      { sizeTokens: 10.5, overlapTokens: 0 },
      { sizeTokens: 8192, overlapTokens: 0 },
      { sizeTokens: 10, overlapTokens: -1 },
      { sizeTokens: 10, overlapTokens: 10 },
      { sizeTokens: 10 },
    ]) {
      await expectError(
        await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
        400,
        "INVALID_INGESTION_OPTIONS",
      );
    }
    await expect((await fetch(url)).json()).resolves.toMatchObject({ runs: [] });

    // Populate the default chunk set with a mocked provider so the HTTP retry uses the cache.
    const { client } = mockChunkEmbeddings();
    await persistDocumentVersionChunks(
      database.db,
      storageDirectory,
      projectId,
      knowledgeBaseId,
      documentVersionId,
      { client },
    );
    const retried = await fetch(url, { method: "POST" });
    expect(retried.status).toBe(201);
    const retry = await retried.json();
    expect(retry).toMatchObject({
      status: "ready",
      stage: "complete",
      chunkCount: 1,
      reused: true,
    });
    const history = await fetch(url);
    expect(history.headers.get("Cache-Control")).toBe("no-store");
    await expect(history.json()).resolves.toMatchObject({
      uploadStatus: "uploaded",
      runs: [
        { id: retry.id, status: "ready", reused: true },
        { status: "ready", reused: false },
      ],
    });
  });

  it("exposes the embedding stage and marks an expired run interrupted", async () => {
    const uploaded = await upload(documentForm("policy.md"));
    const { documentVersionId } = await uploaded.json();
    let release: (response: Response) => void = () => {};
    const provider = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockReturnValue(provider);
    const client = new OpenAI({ apiKey: "test-key", fetch: fetchMock });
    const url = ingestionUrl(documentVersionId);
    const inFlight = runDocumentIngestion(
      database.db,
      storageDirectory,
      projectId,
      knowledgeBaseId,
      documentVersionId,
      { client },
    );

    try {
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      await expect((await fetch(url)).json()).resolves.toMatchObject({
        runs: [{ status: "processing", stage: "embedding" }],
      });
      await database.db
        .update(documentIngestionRuns)
        .set({ deadlineAt: sql`clock_timestamp() - interval '1 second'` })
        .where(eq(documentIngestionRuns.documentVersionId, documentVersionId));
      await expect((await fetch(url)).json()).resolves.toMatchObject({
        runs: [{ status: "failed", stage: "embedding", failureReason: "interrupted" }],
      });
    } finally {
      release(
        Response.json({
          model: "text-embedding-3-small",
          usage: { prompt_tokens: 2 },
          data: [{ index: 0, embedding: embeddingVector(0) }],
        }),
      );
      await expect(inFlight).resolves.toMatchObject({
        run: { status: "failed", failureReason: "interrupted" },
      });
    }
    expect(
      await database.db.$count(
        documentChunks,
        eq(documentChunks.documentVersionId, documentVersionId),
      ),
    ).toBe(0);

    const { client: retryClient } = mockChunkEmbeddings();
    await expect(
      runDocumentIngestion(
        database.db,
        storageDirectory,
        projectId,
        knowledgeBaseId,
        documentVersionId,
        { client: retryClient },
      ),
    ).resolves.toMatchObject({ run: { status: "ready", chunkCount: 1, reused: false } });
    expect(
      await database.db.$count(
        documentIngestionRuns,
        eq(documentIngestionRuns.documentVersionId, documentVersionId),
      ),
    ).toBe(2);
  });

  it("rolls back inserted chunks if the ready transition fails", async () => {
    const uploaded = await upload(documentForm("policy.md"));
    const { documentVersionId } = await uploaded.json();
    const { client } = mockChunkEmbeddings();
    await database.db
      .execute(sql`CREATE FUNCTION reject_ready() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'Test failure after chunk insert'; END;
    $$`);
    await database.db
      .execute(sql`CREATE TRIGGER reject_ready BEFORE UPDATE ON document_ingestion_runs
      FOR EACH ROW WHEN (NEW.status = 'ready') EXECUTE FUNCTION reject_ready()`);
    try {
      const result = await runDocumentIngestion(
        database.db,
        storageDirectory,
        projectId,
        knowledgeBaseId,
        documentVersionId,
        { client },
      );
      expect(result?.run).toMatchObject({
        status: "failed",
        stage: "storing",
        failureReason: "processing_failed",
      });
      expect(
        await database.db.$count(
          documentChunks,
          eq(documentChunks.documentVersionId, documentVersionId),
        ),
      ).toBe(0);
    } finally {
      await database.db.execute(sql`DROP TRIGGER reject_ready ON document_ingestion_runs`);
      await database.db.execute(sql`DROP FUNCTION reject_ready()`);
    }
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
    await expectError(await upload(documentForm("policy.docx")), 415, "UNSUPPORTED_DOCUMENT_TYPE");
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

  it("deletes one version and its evidence while preserving another version", async () => {
    const uploaded = await upload(documentForm("policy.md"));
    const { documentId, documentVersionId } = await uploaded.json();
    const { client } = mockChunkEmbeddings();
    await persistDocumentVersionChunks(
      database.db,
      storageDirectory,
      projectId,
      knowledgeBaseId,
      documentVersionId,
      { client },
    );
    const [firstVersion] = await database.db
      .select()
      .from(documentVersions)
      .where(eq(documentVersions.id, documentVersionId));

    const nextBytes = Buffer.from("Revised policy");
    const [next] = await database.db
      .insert(documentVersions)
      .values({
        documentId,
        version: 2,
        filename: "policy.md",
        mediaType: "text/markdown",
        sizeBytes: nextBytes.length,
        storageKey: randomUUID(),
        contentHash: createHash("sha256").update(nextBytes).digest("hex"),
      })
      .returning();
    await writeOriginalDocument(storageDirectory, next.storageKey, nextBytes);
    await persistDocumentVersionChunks(
      database.db,
      storageDirectory,
      projectId,
      knowledgeBaseId,
      next.id,
      { client },
    );

    const base = `${database.baseUrl}/projects/${projectId}/knowledge-bases/${knowledgeBaseId}/documents/${documentId}`;
    const versionUrl = `${base}/versions/${documentVersionId}`;
    await expectError(
      await fetch(versionUrl.replace(projectId, otherProjectId), { method: "DELETE" }),
      404,
      "DOCUMENT_VERSION_NOT_FOUND",
    );
    expect((await fetch(versionUrl, { method: "DELETE" })).status).toBe(204);
    const [deleted] = await database.db
      .select()
      .from(documentVersions)
      .where(eq(documentVersions.id, documentVersionId));
    expect(deleted).toMatchObject({
      deletedAt: expect.any(Date),
      storageCleanedAt: expect.any(Date),
    });
    expect(
      await database.db.$count(
        documentChunks,
        eq(documentChunks.documentVersionId, documentVersionId),
      ),
    ).toBe(0);
    expect(
      await database.db.$count(
        documentIngestionRuns,
        eq(documentIngestionRuns.documentVersionId, documentVersionId),
      ),
    ).toBe(1);
    await expect(readFile(join(storageDirectory, firstVersion.storageKey))).rejects.toMatchObject({
      code: "ENOENT",
    });
    await expect(readFile(join(storageDirectory, next.storageKey))).resolves.toEqual(nextBytes);
    expect(
      await database.db.$count(documentChunks, eq(documentChunks.documentVersionId, next.id)),
    ).toBe(1);
    await expectError(
      await fetch(ingestionUrl(documentVersionId), { method: "POST" }),
      404,
      "DOCUMENT_VERSION_NOT_FOUND",
    );

    const repeated = await upload(documentForm("policy.md"));
    expect(repeated.status).toBe(201);
    expect((await repeated.json()).documentId).not.toBe(documentId);
    expect((await fetch(base, { method: "DELETE" })).status).toBe(204);
    const [nextDeleted] = await database.db
      .select()
      .from(documentVersions)
      .where(eq(documentVersions.id, next.id));
    expect(nextDeleted).toMatchObject({
      deletedAt: expect.any(Date),
      storageCleanedAt: expect.any(Date),
    });
    expect(
      await database.db.$count(documentChunks, eq(documentChunks.documentVersionId, next.id)),
    ).toBe(0);
    await expect(readFile(join(storageDirectory, next.storageKey))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("retries local file cleanup after a failed deletion and keeps the original deletion time", async () => {
    const uploaded = await upload(documentForm("policy.md"));
    const { documentId, documentVersionId } = await uploaded.json();
    const [version] = await database.db
      .select()
      .from(documentVersions)
      .where(eq(documentVersions.id, documentVersionId));
    const path = join(storageDirectory, version.storageKey);
    const backup = `${path}-backup`;
    await rename(path, backup);
    await mkdir(path);
    const url = `${database.baseUrl}/projects/${projectId}/knowledge-bases/${knowledgeBaseId}/documents/${documentId}`;
    let deletedAt: Date | null;
    try {
      await expectError(await fetch(url, { method: "DELETE" }), 500, "INTERNAL_SERVER_ERROR");
      const [pending] = await database.db
        .select()
        .from(documentVersions)
        .where(eq(documentVersions.id, documentVersionId));
      expect(pending).toMatchObject({ deletedAt: expect.any(Date), storageCleanedAt: null });
      deletedAt = pending.deletedAt;
    } finally {
      await rm(path, { recursive: true });
      await rename(backup, path);
    }

    expect((await fetch(url, { method: "DELETE" })).status).toBe(204);
    expect((await fetch(url, { method: "DELETE" })).status).toBe(204);
    const [cleaned] = await database.db
      .select()
      .from(documentVersions)
      .where(eq(documentVersions.id, documentVersionId));
    expect(cleaned).toMatchObject({ deletedAt, storageCleanedAt: expect.any(Date) });
    await expect(readFile(path)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("prevents in-flight ingestion from restoring chunks after deletion", async () => {
    const uploaded = await upload(documentForm("policy.md"));
    const { documentId, documentVersionId } = await uploaded.json();
    let release: (response: Response) => void = () => {};
    const provider = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockReturnValue(provider);
    const client = new OpenAI({ apiKey: "test-key", fetch: fetchMock });
    const run = runDocumentIngestion(
      database.db,
      storageDirectory,
      projectId,
      knowledgeBaseId,
      documentVersionId,
      { client },
    );
    try {
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      const url = `${database.baseUrl}/projects/${projectId}/knowledge-bases/${knowledgeBaseId}/documents/${documentId}`;
      expect((await fetch(url, { method: "DELETE" })).status).toBe(204);
    } finally {
      release(
        Response.json({
          model: "text-embedding-3-small",
          usage: { prompt_tokens: 2 },
          data: [{ index: 0, embedding: embeddingVector(0) }],
        }),
      );
      await expect(run).resolves.toMatchObject({
        run: { status: "failed", failureReason: "interrupted" },
      });
    }
    expect(
      await database.db.$count(
        documentChunks,
        eq(documentChunks.documentVersionId, documentVersionId),
      ),
    ).toBe(0);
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
