import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDatabaseTestServer } from "../../../test/database-server.ts";
import { knowledgeBases, projects } from "../../db/schema.ts";

function documentForm(filename: string, text = "Example policy", field = "file") {
  const form = new FormData();
  form.append(field, new Blob([text]), filename);
  return form;
}

describe("project-scoped document uploads", () => {
  let database: Awaited<ReturnType<typeof startDatabaseTestServer>>;
  let projectId: string;
  let otherProjectId: string;
  let knowledgeBaseId: string;

  beforeAll(async () => {
    database = await startDatabaseTestServer();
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
    await database?.close();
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
  ])("receives %s and reports its size and format", async (filename, mediaType) => {
    const response = await upload(documentForm(filename, "Olá"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      filename,
      mediaType,
      sizeBytes: 4,
      stored: false,
    });
  });

  it("accepts a file at the 1 MiB boundary", async () => {
    const response = await upload(documentForm("policy.txt", "a".repeat(1024 * 1024)));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ sizeBytes: 1024 * 1024 });
  });

  it("rejects a file above the 1 MiB boundary", async () => {
    await expectError(
      await upload(documentForm("policy.txt", "a".repeat(1024 * 1024 + 1))),
      413,
      "DOCUMENT_TOO_LARGE",
    );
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
});
