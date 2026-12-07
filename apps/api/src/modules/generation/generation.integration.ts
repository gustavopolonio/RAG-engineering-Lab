import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import OpenAI from "openai";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDatabaseTestServer } from "../../../test/database-server.ts";
import { embeddingSettings } from "../../ai/embeddings.ts";
import { knowledgeBases, projects } from "../../db/schema.ts";
import { deleteDocumentVersion } from "../documents/deletion.service.ts";
import { runDocumentIngestion } from "../documents/ingestion.service.ts";
import { uploadDocument } from "../documents/upload.service.ts";
import { publishIndexVersion } from "../retrieval/service.ts";
import { groundedAnswerPrompt } from "./prompts.ts";

const returnsText = "Customers can return items within 30 days.";
const oversizedText = "Shipping" + " token".repeat(2_600);
const question = "What is the return window?";
const unrelatedQuestion = "Does the store repair bicycles?";
const fallbackAnswer =
  "The retrieved sources do not provide enough evidence to answer this question.";

function embeddingResponse(options?: RequestInit) {
  const { input } = JSON.parse(String(options?.body)) as { input: string[] };
  return Response.json({
    model: embeddingSettings.model,
    usage: { prompt_tokens: input.length },
    data: input.map((text, index) => {
      const embedding = Array<number>(embeddingSettings.dimensions).fill(0);
      const dimension = text === oversizedText ? 1 : text === unrelatedQuestion ? 2 : 0;
      embedding[dimension] = 1;
      return { index, embedding };
    }),
  });
}

function generationResponse(
  output = {
    status: "answered",
    answer: "You have 30 days.",
    citedSourceIds: ["S1"],
  },
) {
  return Response.json({
    object: "response",
    model: "gpt-6-luna",
    status: "completed",
    output: [
      {
        type: "message",
        role: "assistant",
        content: [
          {
            type: "output_text",
            text: JSON.stringify(output),
          },
        ],
      },
    ],
  });
}

describe("project-scoped grounded generation", () => {
  const openaiFetch = vi.fn<typeof globalThis.fetch>();
  const client = new OpenAI({
    apiKey: "test-key",
    baseURL: "https://example.test/v1",
    fetch: openaiFetch,
  });
  let database: Awaited<ReturnType<typeof startDatabaseTestServer>>;
  let storageDirectory: string;

  beforeAll(async () => {
    storageDirectory = await mkdtemp(join(tmpdir(), "rag-lab-generation-"));
    database = await startDatabaseTestServer(storageDirectory, client);
  });

  beforeEach(() => {
    openaiFetch.mockReset().mockImplementation(async (url, options) => {
      if (String(url).endsWith("/embeddings")) return embeddingResponse(options);
      expect(String(url)).toBe("https://example.test/v1/responses");
      return generationResponse();
    });
  });

  afterAll(async () => {
    try {
      await database?.close();
    } finally {
      if (storageDirectory) await rm(storageDirectory, { recursive: true, force: true });
    }
  });

  async function createFixture() {
    const { db } = database;
    const [project] = await db.insert(projects).values({ name: "DemoShop" }).returning();
    const [knowledgeBase] = await db
      .insert(knowledgeBases)
      .values({ projectId: project.id, name: "Policies" })
      .returning();
    const scope = { projectId: project.id, knowledgeBaseId: knowledgeBase.id };

    async function uploadAndProcess(originalname: string, text: string) {
      const buffer = Buffer.from(text);
      const source = await uploadDocument(db, storageDirectory, scope, async () => ({
        originalname,
        size: buffer.length,
        buffer,
      }));
      const result = await runDocumentIngestion(
        db,
        storageDirectory,
        scope.projectId,
        scope.knowledgeBaseId,
        source.documentVersionId,
        {
          client,
          chunking: { sizeTokens: 4_096, overlapTokens: 0 },
        },
      );
      if (!result || result.run.status !== "ready") throw new Error("Fixture ingestion failed.");
      expect(result.run.chunkCount).toBe(1);
      return { source, runId: result.run.id };
    }

    const returns = await uploadAndProcess("returns.txt", returnsText);
    const shipping = await uploadAndProcess("shipping.txt", oversizedText);
    const index = await publishIndexVersion(db, {
      ...scope,
      ingestionRunIds: [shipping.runId, returns.runId],
    });
    openaiFetch.mockClear();
    return {
      scope,
      source: returns.source,
      indexVersionId: index.id,
      oversizedRunId: shipping.runId,
    };
  }

  function answer(
    projectId: string,
    indexVersionId: string,
    options: { query?: string; minSimilarity?: number } = {},
  ) {
    return fetch(`${database.baseUrl}/projects/${projectId}/generation/answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ indexVersionId, query: question, topK: 2, ...options }),
    });
  }

  it("generates an answer from budgeted context and returns matching source provenance", async () => {
    const { scope, source, indexVersionId } = await createFixture();
    const response = await answer(scope.projectId, indexVersionId);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const citation = {
      sourceId: "S1",
      chunkId: expect.any(String),
      documentVersionId: source.documentVersionId,
      filename: "returns.txt",
      startByte: 0,
      endByte: Buffer.byteLength(returnsText),
    };
    const result = await response.json();
    expect(result).toEqual({
      indexVersionId,
      prompt: { id: groundedAnswerPrompt.id, version: groundedAnswerPrompt.version },
      sources: [{ ...citation, content: returnsText }],
      generation: {
        status: "answered",
        answer: "You have 30 days.",
        citations: [citation],
        telemetry: { model: "gpt-6-luna" },
      },
    });
    expect(result.generation.citations[0].chunkId).toBe(result.sources[0].chunkId);
    expect(openaiFetch.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual([
      "/v1/embeddings",
      "/v1/responses",
    ]);
    const providerRequest = JSON.parse(String(openaiFetch.mock.calls[1][1]?.body));
    expect(providerRequest).toMatchObject({
      instructions: groundedAnswerPrompt.instructions,
      model: "gpt-6-luna",
      max_output_tokens: 400,
    });
    expect(JSON.parse(providerRequest.input)).toEqual({
      question,
      sources: [{ sourceId: "S1", content: returnsText }],
    });

    const [otherProject] = await database.db
      .insert(projects)
      .values({ name: "Other project" })
      .returning();
    openaiFetch.mockClear();
    const foreign = await answer(otherProject.id, indexVersionId);
    expect(foreign.status).toBe(404);
    expect(openaiFetch).not.toHaveBeenCalled();
  });

  it("rejects a generated result when its index becomes unavailable during the provider call", async () => {
    const { scope, source, indexVersionId } = await createFixture();
    openaiFetch.mockImplementation(async (url, options) => {
      if (String(url).endsWith("/embeddings")) return embeddingResponse(options);
      await deleteDocumentVersion(database.db, storageDirectory, { ...scope, ...source });
      return generationResponse();
    });

    const response = await answer(scope.projectId, indexVersionId);
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "INDEX_VERSION_UNAVAILABLE" },
    });
    expect(openaiFetch).toHaveBeenCalledTimes(2);
  });

  it("returns insufficient evidence without generation when retrieval or context selection is empty", async () => {
    const { scope, indexVersionId, oversizedRunId } = await createFixture();
    const oversizedIndex = await publishIndexVersion(database.db, {
      ...scope,
      ingestionRunIds: [oversizedRunId],
    });
    const noMatches = await answer(scope.projectId, indexVersionId, {
      query: unrelatedQuestion,
      minSimilarity: 0.5,
    });
    const noPassagesFit = await answer(scope.projectId, oversizedIndex.id);

    for (const [response, selectedId] of [
      [noMatches, indexVersionId],
      [noPassagesFit, oversizedIndex.id],
    ] as const) {
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({
        indexVersionId: selectedId,
        prompt: { id: groundedAnswerPrompt.id, version: groundedAnswerPrompt.version },
        sources: [],
        generation: { status: "insufficient_evidence", answer: fallbackAnswer, citations: [] },
      });
    }
    expect(openaiFetch.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual([
      "/v1/embeddings",
      "/v1/embeddings",
    ]);
  });

  it("keeps cited partial guidance and replaces uncited model text with the fallback", async () => {
    const { scope, indexVersionId } = await createFixture();
    const partialGuidance =
      "Returns are accepted within 30 days. The passages do not say whether the window can be extended.";
    const unsupportedText = "You can get a 30-day extension by calling support.";
    const outputs = [
      { status: "insufficient_evidence", answer: partialGuidance, citedSourceIds: ["S1"] },
      { status: "insufficient_evidence", answer: unsupportedText, citedSourceIds: [] },
    ];
    openaiFetch.mockImplementation(async (url, options) => {
      if (String(url).endsWith("/embeddings")) return embeddingResponse(options);
      return generationResponse(outputs.shift());
    });

    const partial = await answer(scope.projectId, indexVersionId);
    expect(partial.status).toBe(200);
    await expect(partial.json()).resolves.toMatchObject({
      generation: {
        status: "insufficient_evidence",
        answer: partialGuidance,
        citations: [{ sourceId: "S1", filename: "returns.txt" }],
      },
    });

    const uncited = await answer(scope.projectId, indexVersionId);
    expect(uncited.status).toBe(200);
    await expect(uncited.json()).resolves.toMatchObject({
      sources: [{ sourceId: "S1", filename: "returns.txt" }],
      generation: {
        status: "insufficient_evidence",
        answer: fallbackAnswer,
        citations: [],
        telemetry: { model: "gpt-6-luna" },
      },
    });
  });
});
