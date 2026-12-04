import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDatabaseTestServer } from "../../../test/database-server.ts";
import { documents, documentVersions, knowledgeBases, projects } from "../../db/schema.ts";

function documentForm(filename: string, contents: BlobPart = "Example policy", field = "file") {
  const form = new FormData();
  form.append(field, new Blob([contents]), filename);
  return form;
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
    ["policy.txt", "text/plain"],
    ["policy.MD", "text/markdown"],
  ])("stores %s byte for byte with its first version", async (filename, mediaType) => {
    const text = "\uFEFFOlá\r\nReturns policy\r\n";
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
    await expect(readFile(join(storageDirectory, version.storageKey))).resolves.toEqual(
      Buffer.from(text),
    );
  });

  it("accepts a file at the 1 MiB boundary", async () => {
    const response = await upload(documentForm("policy.txt", "a".repeat(1024 * 1024)));
    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({ sizeBytes: 1024 * 1024 });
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
