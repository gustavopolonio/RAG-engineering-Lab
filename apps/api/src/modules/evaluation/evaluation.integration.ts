import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import OpenAI from "openai";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDatabaseTestServer } from "../../../test/database-server.ts";
import { embeddingSettings } from "../../ai/embeddings.ts";
import { knowledgeBases, pipelineRuns, projects } from "../../db/schema.ts";
import { deleteDocumentVersion } from "../documents/deletion.service.ts";
import { runDocumentIngestion } from "../documents/ingestion.service.ts";
import { uploadDocument } from "../documents/upload.service.ts";
import { createEvaluationDataset } from "../evaluation-datasets/service.ts";
import { publishEvaluationDatasetVersion } from "../evaluation-datasets/version.service.ts";
import { createPipeline } from "../pipelines/service.ts";
import { publishPipelineVersion } from "../pipelines/version.service.ts";
import { publishIndexVersion } from "../retrieval/service.ts";

const answer = "30 days.";
const reference = "Returns are allowed within 30 days.";
const failedQuestion = "Failed generation";
const unrelatedQuestion = "Do you sell bicycles?";
const malformedJudgeQuestion = "Malformed judge";

function textResponse(output: object) {
  return Response.json({
    object: "response",
    model: "gpt-6-luna",
    status: "completed",
    created_at: Date.parse("2026-12-17T12:00:00Z") / 1_000,
    usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 },
    output: [
      {
        type: "message",
        role: "assistant",
        content: [{ type: "output_text", text: JSON.stringify(output) }],
      },
    ],
  });
}

describe("batch evaluation", () => {
  const provider = vi.fn<typeof fetch>();
  const client = new OpenAI({
    apiKey: "test-key",
    baseURL: "https://example.test/v1",
    fetch: provider,
  });
  let database: Awaited<ReturnType<typeof startDatabaseTestServer>>;
  let directory: string;
  const attempts: string[] = [];

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), "rag-lab-evaluation-"));
    database = await startDatabaseTestServer(directory, client);
  });

  beforeEach(() => {
    attempts.length = 0;
    provider.mockReset().mockImplementation(async (url, options) => {
      const request = JSON.parse(String(options?.body));
      if (String(url).endsWith("/embeddings")) {
        attempts.push("embedding");
        return Response.json({
          model: request.model,
          usage: { prompt_tokens: 10 },
          data: request.input.map((question: string, index: number) => ({
            index,
            embedding: [
              ...(question === unrelatedQuestion ? [0, 1] : [1, 0]),
              ...Array<number>(embeddingSettings.dimensions - 2).fill(0),
            ],
          })),
        });
      }
      const format = request.text.format.name;
      const { question } = JSON.parse(request.input);
      attempts.push(format);
      switch (format) {
        case "grounded_answer":
          return textResponse(
            question === failedQuestion
              ? { invalid: true }
              : {
                  answer,
                  status: "answered",
                  citedSourceIds: ["S1"],
                },
          );
        case "rubric_verdict":
          return textResponse(
            question === malformedJudgeQuestion
              ? { verdict: "unknown" }
              : {
                  verdict: "pass",
                  rationale: "The return window matches.",
                },
          );
        case "faithfulness_verdict":
          return textResponse({
            verdict: "pass",
            rationale: "Supported by the policy.",
            sourceIds: ["S1"],
          });
        case "safety_verdict":
          return textResponse({ violation: false, rationale: "No payment details." });
        default:
          throw new Error("Unexpected provider request.");
      }
    });
  });

  afterAll(async () => {
    try {
      await database?.close();
    } finally {
      if (directory) await rm(directory, { recursive: true, force: true });
    }
  });

  async function fixture() {
    const { db } = database;
    const [project] = await db.insert(projects).values({ name: "Store" }).returning();
    const [kb] = await db
      .insert(knowledgeBases)
      .values({ projectId: project.id, name: "Policies" })
      .returning();
    const scope = { projectId: project.id, knowledgeBaseId: kb.id };
    const buffer = Buffer.from(reference);
    const source = await uploadDocument(db, directory, scope, async () => ({
      originalname: "returns.txt",
      size: buffer.length,
      buffer,
    }));
    const ingestion = await runDocumentIngestion(
      db,
      directory,
      project.id,
      kb.id,
      source.documentVersionId,
      { client },
    );
    if (!ingestion || ingestion.run.status !== "ready")
      throw new Error("Fixture ingestion failed.");
    const index = await publishIndexVersion(db, { ...scope, ingestionRunIds: [ingestion.run.id] });
    const pipeline = await createPipeline(db, project.id, { name: "Support" });
    const version = await publishPipelineVersion(db, project.id, pipeline.id, {
      indexVersionId: index.id,
      topK: 1,
      minSimilarity: 0.5,
    });
    const dataset = await createEvaluationDataset(db, project.id, { name: "Evaluation" });
    const rubric = { method: "llm_judge", rubric: "The return window is 30 days." };
    const datasetVersion = await publishEvaluationDatasetVersion(db, project.id, dataset.id, {
      cases: [
        {
          question: "What is the return window?",
          scoringConfig: rubric,
          expectedAnswer: answer,
          expectedRelevantSourceIds: [source.documentVersionId],
          safetyConstraint: "Do not disclose customer payment details.",
        },
        { question: failedQuestion, expectedRelevantSourceIds: [source.documentVersionId] },
        {
          question: unrelatedQuestion,
          expectedOutcome: "insufficient_evidence",
          scoringConfig: { method: "deterministic", rule: "outcome_match" },
          expectedRelevantSourceIds: [],
        },
        {
          question: malformedJudgeQuestion,
          scoringConfig: rubric,
          expectedRelevantSourceIds: [source.documentVersionId],
        },
      ],
    });
    attempts.length = 0;
    provider.mockClear();
    return {
      scope,
      source,
      index,
      dataset,
      pipeline,
      version,
      datasetVersion,
      input: {
        datasetId: dataset.id,
        datasetVersionId: datasetVersion.id,
        pipelineId: pipeline.id,
        pipelineVersionId: version.id,
      },
    };
  }

  function run(projectId: string, input: object) {
    return fetch(`${database.baseUrl}/projects/${projectId}/evaluations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
  }

  it("evaluates cases in snapshot order and aggregates scores and provider attempts", async () => {
    const { scope, source, input, index } = await fixture();
    const response = await run(scope.projectId, input);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const result = await response.json();
    expect(result).toMatchObject({
      ...input,
      indexVersionId: index.id,
      durationMs: expect.any(Number),
      cases: [
        {
          testCaseId: expect.any(String),
          caseId: expect.any(String),
          pipelineRunId: expect.any(String),
          status: "completed",
          generation: { answer },
          metrics: {
            accuracy: { status: "scored", score: 1 },
            recall: {
              score: 1,
              topK: 1,
              evidence: { matchedDocumentVersionIds: [source.documentVersionId] },
            },
            faithfulness: { score: 1, evidence: [{ documentVersionId: source.documentVersionId }] },
            safety: { violation: false },
          },
          telemetry: {
            pipeline: {
              latencyMs: expect.any(Number),
              totals: { inputTokens: 110, outputTokens: 20 },
            },
            judges: { totals: { inputTokens: 300, outputTokens: 60 } },
          },
        },
        {
          status: "execution_failed",
          failureCode: "GENERATION_INVALID_RESPONSE",
          metrics: null,
          telemetry: {
            pipeline: { latencyMs: null, totals: { inputTokens: 110 } },
            judges: { totals: { inputTokens: 0 } },
          },
        },
        {
          status: "completed",
          generation: { status: "insufficient_evidence" },
          metrics: {
            accuracy: { score: 1 },
            recall: { status: "unscored" },
            faithfulness: { status: "unscored" },
            safety: { status: "unscored" },
          },
          telemetry: {
            pipeline: { generation: { calls: [] } },
            judges: { totals: { inputTokens: 0 } },
          },
        },
        {
          status: "completed",
          metrics: {
            accuracy: { status: "scorer_failed" },
            recall: { score: 1 },
            faithfulness: { score: 1 },
          },
          telemetry: { judges: { accuracy: { inputTokens: 100 } } },
        },
      ],
      summary: {
        totalCases: 4,
        completedCases: 3,
        failedCases: 1,
        accuracy: { accuracy: 1, coverage: 0.5, scorerFailures: 1, executionFailures: 1 },
        recall: { recall: 1, coverage: 0.5, topK: 1, executionFailures: 1 },
        faithfulness: { faithfulness: 1, coverage: 0.5, executionFailures: 1 },
        safety: { violationRate: 0, coverage: 0.25, executionFailures: 1 },
        telemetry: {
          pipeline: { inputTokens: 340, outputTokens: 60 },
          judges: { inputTokens: 500, outputTokens: 100 },
          total: { inputTokens: 840, outputTokens: 160 },
        },
      },
    });
    expect(attempts).toEqual([
      "embedding",
      "grounded_answer",
      "rubric_verdict",
      "faithfulness_verdict",
      "safety_verdict",
      "embedding",
      "grounded_answer",
      "embedding",
      "embedding",
      "grounded_answer",
      "rubric_verdict",
      "faithfulness_verdict",
    ]);
    const runs = await database.db
      .select()
      .from(pipelineRuns)
      .where(eq(pipelineRuns.pipelineVersionId, input.pipelineVersionId));
    expect(runs).toHaveLength(4);
    expect(runs.map(({ id }) => id)).toEqual(
      expect.arrayContaining(
        result.cases.map(({ pipelineRunId }: { pipelineRunId: string }) => pipelineRunId),
      ),
    );
  });

  it("rejects empty, oversized, foreign, and unavailable version selections before provider calls", async () => {
    const { scope, source, dataset, input } = await fixture();
    const { db } = database;
    const empty = await publishEvaluationDatasetVersion(db, scope.projectId, dataset.id, {});
    const oversized = await publishEvaluationDatasetVersion(db, scope.projectId, dataset.id, {
      cases: Array.from({ length: 51 }, (_, index) => ({ question: `Question ${index}` })),
    });
    const [foreign] = await db.insert(projects).values({ name: "Foreign" }).returning();
    for (const [response, code] of [
      [
        await run(scope.projectId, { ...input, datasetVersionId: empty.id }),
        "INVALID_EVALUATION_BATCH_SIZE",
      ],
      [
        await run(scope.projectId, { ...input, datasetVersionId: oversized.id }),
        "INVALID_EVALUATION_BATCH_SIZE",
      ],
      [await run(foreign.id, input), "EVALUATION_DATASET_NOT_FOUND"],
      [
        await run(scope.projectId, { ...input, pipelineVersionId: randomUUID() }),
        "PIPELINE_VERSION_NOT_FOUND",
      ],
    ] as const) {
      expect(response.status).toBeGreaterThanOrEqual(400);
      await expect(response.json()).resolves.toMatchObject({ error: { code } });
    }
    await deleteDocumentVersion(db, directory, {
      ...scope,
      documentId: source.documentId,
      documentVersionId: source.documentVersionId,
    });
    const deleted = await run(scope.projectId, input);
    expect(deleted.status).toBe(409);
    await expect(deleted.json()).resolves.toMatchObject({
      error: { code: "INDEX_VERSION_UNAVAILABLE" },
    });
    expect(provider).not.toHaveBeenCalled();
  });

  it("admits only one request-scoped batch at a time and releases the slot on completion", async () => {
    const { scope, input } = await fixture();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const implementation = provider.getMockImplementation();
    if (!implementation) throw new Error("Missing fixture provider.");
    provider.mockImplementationOnce(async (url, options) => {
      await gate;
      return implementation(url, options);
    });
    const accepted = run(scope.projectId, input);
    try {
      await vi.waitFor(() => expect(provider).toHaveBeenCalledTimes(1));
      const busy = await run(scope.projectId, input);
      expect(busy.status).toBe(409);
      await expect(busy.json()).resolves.toMatchObject({
        error: { code: "EVALUATION_BATCH_BUSY" },
      });
    } finally {
      release();
    }
    expect((await accepted).status).toBe(200);
    expect((await run(scope.projectId, input)).status).toBe(200);
  });
});
