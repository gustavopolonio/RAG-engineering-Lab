import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import OpenAI from "openai";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDatabaseTestServer } from "../../../test/database-server.ts";
import { embeddingSettings } from "../../ai/embeddings.ts";
import {
  evaluationResults,
  evaluationRuns,
  knowledgeBases,
  pipelineRuns,
  projects,
} from "../../db/schema.ts";
import { deleteDocumentVersion } from "../documents/deletion.service.ts";
import { runDocumentIngestion } from "../documents/ingestion.service.ts";
import { uploadDocument } from "../documents/upload.service.ts";
import { selectEvaluationTestCases } from "../evaluation-datasets/case.queries.ts";
import {
  createEvaluationDataset,
  deleteEvaluationDataset,
} from "../evaluation-datasets/service.ts";
import { publishEvaluationDatasetVersion } from "../evaluation-datasets/version.service.ts";
import { createPipeline } from "../pipelines/service.ts";
import { publishPipelineVersion } from "../pipelines/version.service.ts";
import { publishIndexVersion } from "../retrieval/service.ts";

const answer = "30 days.";
const reference = "Returns are allowed within 30 days.";
const failedQuestion = "Failed generation";
const unrelatedQuestion = "Do you sell bicycles?";
const malformedJudgeQuestion = "Malformed judge";

function textResponse(output: object, model = "gpt-6-luna") {
  return Response.json({
    object: "response",
    model,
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
      ingestionRunId: ingestion.run.id,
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

  function history(projectId: string, runId?: string) {
    return fetch(
      `${database.baseUrl}/projects/${projectId}/evaluations${runId ? "/" + runId : ""}`,
    );
  }

  it("evaluates cases in snapshot order and aggregates scores and provider attempts", async () => {
    const { scope, source, input, index } = await fixture();
    const response = await run(scope.projectId, { ...input, concurrency: 1 });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const result = await response.json();
    expect(response.headers.get("evaluation-run-id")).toBe(result.runId);
    expect(result).toMatchObject({
      ...input,
      runId: expect.any(String),
      status: "completed",
      concurrency: 1,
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
            precision: { score: 1, topK: 1, evidence: { irrelevantDocumentVersionIds: [] } },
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
            precision: { status: "unscored", reason: "no_relevant_sources_and_no_results" },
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
            precision: { score: 1 },
            faithfulness: { score: 1 },
          },
          telemetry: { judges: { accuracy: { inputTokens: 100 } } },
        },
      ],
      summary: {
        totalCases: 4,
        completedCases: 3,
        failedCases: 1,
        notRunCases: 0,
        accuracy: { accuracy: 1, coverage: 0.5, scorerFailures: 1, executionFailures: 1 },
        recall: { recall: 1, coverage: 0.5, topK: 1, executionFailures: 1 },
        precision: { precision: 1, coverage: 0.5, topK: 1, executionFailures: 1, emptyCases: 1 },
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
    const savedResponse = await history(scope.projectId, result.runId);
    expect(savedResponse.status).toBe(200);
    expect(savedResponse.headers.get("cache-control")).toBe("no-store");
    await expect(savedResponse.json()).resolves.toEqual(result);
    const saved = await database.db
      .select()
      .from(evaluationResults)
      .where(eq(evaluationResults.evaluationRunId, result.runId));
    expect(saved).toHaveLength(4);
    expect(saved).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          status: "completed",
          generation: expect.objectContaining({ answer }),
          metrics: expect.objectContaining({ precision: expect.objectContaining({ score: 1 }) }),
          telemetry: expect.any(Object),
        }),
        expect.objectContaining({
          status: "execution_failed",
          failureCode: "GENERATION_INVALID_RESPONSE",
          telemetry: expect.any(Object),
        }),
      ]),
    );
    // Simulate an evaluation saved before precision was added to the JSON payload.
    for (const row of saved) {
      if (!row.metrics) continue;
      const { precision, ...legacyMetrics } = row.metrics;
      expect(precision).toBeDefined();
      await database.db
        .update(evaluationResults)
        .set({ metrics: legacyMetrics })
        .where(eq(evaluationResults.id, row.id));
    }
    provider.mockClear();
    const legacyHistory = await history(scope.projectId, result.runId);
    expect(legacyHistory.status).toBe(200);
    await expect(legacyHistory.json()).resolves.toEqual(result);
    expect(provider).not.toHaveBeenCalled();
    const historicalRows = await database.db
      .select()
      .from(evaluationResults)
      .where(eq(evaluationResults.evaluationRunId, result.runId));
    expect(historicalRows.every(({ metrics }) => metrics?.precision === undefined)).toBe(true);
    const retried = await run(scope.projectId, { ...input, concurrency: 1 });
    expect(retried.status).toBe(200);
    const retry = await retried.json();
    expect(retry.runId).not.toBe(result.runId);
    expect(retry.cases.map(({ testCaseId }: { testCaseId: string }) => testCaseId)).toEqual(
      result.cases.map(({ testCaseId }: { testCaseId: string }) => testCaseId),
    );
    expect(retry.cases.map(({ id }: { id: string }) => id)).not.toEqual(
      result.cases.map(({ id }: { id: string }) => id),
    );
    const listed = await history(scope.projectId);
    expect(listed.status).toBe(200);
    await expect(listed.json()).resolves.toEqual([
      expect.objectContaining({ runId: retry.runId, status: "completed" }),
      expect.objectContaining({ runId: result.runId, status: "completed" }),
    ]);
    const [other] = await database.db.insert(projects).values({ name: "Other" }).returning();
    expect((await history(other.id, result.runId)).status).toBe(404);
    await expect((await history(other.id)).json()).resolves.toEqual([]);
    await deleteEvaluationDataset(database.db, scope.projectId, input.datasetId);
    expect((await history(scope.projectId, result.runId)).status).toBe(404);
    expect(
      await database.db.$count(
        evaluationResults,
        eq(evaluationResults.evaluationRunId, retry.runId),
      ),
    ).toBe(0);
  });

  it("measures precision against the actual distinct sources returned below the configured Top K", async () => {
    const { scope, source, ingestionRunId, input, dataset, pipeline } = await fixture();
    const { db } = database;
    const buffer = Buffer.from("Standard shipping takes five business days.");
    const extraSource = await uploadDocument(db, directory, scope, async () => ({
      originalname: "shipping.txt",
      size: buffer.length,
      buffer,
    }));
    const ingestion = await runDocumentIngestion(
      db,
      directory,
      scope.projectId,
      scope.knowledgeBaseId,
      extraSource.documentVersionId,
      { client },
    );
    if (!ingestion || ingestion.run.status !== "ready")
      throw new Error("Fixture ingestion failed.");
    const index = await publishIndexVersion(db, {
      ...scope,
      ingestionRunIds: [ingestionRunId, ingestion.run.id],
    });
    const pipelineVersion = await publishPipelineVersion(db, scope.projectId, pipeline.id, {
      indexVersionId: index.id,
      topK: 5,
      minSimilarity: 0.5,
    });
    const datasetVersion = await publishEvaluationDatasetVersion(db, scope.projectId, dataset.id, {
      cases: [
        { question: "Return window?", expectedRelevantSourceIds: [source.documentVersionId] },
        { question: "Unrelated but similar", expectedRelevantSourceIds: [] },
        { question: "Unlabeled question" },
        { question: unrelatedQuestion, expectedRelevantSourceIds: [source.documentVersionId] },
      ],
    });
    provider.mockClear();
    const response = await run(scope.projectId, {
      ...input,
      datasetVersionId: datasetVersion.id,
      pipelineVersionId: pipelineVersion.id,
      concurrency: 1,
    });
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result).toMatchObject({
      cases: [
        {
          metrics: {
            recall: { score: 1 },
            precision: {
              score: 0.5,
              topK: 5,
              evidence: {
                rankedChunks: [expect.any(Object), expect.any(Object)],
                retrievedDocumentVersionIds: expect.arrayContaining([
                  source.documentVersionId,
                  extraSource.documentVersionId,
                ]),
                matchedDocumentVersionIds: [source.documentVersionId],
                irrelevantDocumentVersionIds: [extraSource.documentVersionId],
              },
            },
          },
        },
        { metrics: { recall: { status: "unscored" }, precision: { status: "scored", score: 0 } } },
        { metrics: { precision: { status: "unscored", reason: "unlabeled" } } },
        {
          metrics: {
            recall: { score: 0 },
            precision: { score: 0, evidence: { rankedChunks: [] } },
          },
        },
      ],
      summary: {
        recall: { recall: 0.5, coverage: 0.5 },
        precision: { precision: 1 / 6, coverage: 0.75, topK: 5, scoredCases: 3, unlabeledCases: 1 },
      },
    });
    expect(provider).toHaveBeenCalledTimes(10);
    const saved = await db
      .select()
      .from(evaluationResults)
      .where(eq(evaluationResults.evaluationRunId, result.runId));
    expect(saved).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          metrics: expect.objectContaining({ precision: expect.objectContaining({ score: 0.5 }) }),
        }),
      ]),
    );
    await expect((await history(scope.projectId, result.runId)).json()).resolves.toEqual(result);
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
        await run(scope.projectId, { ...input, judgeModel: "unknown-model" }),
        "INVALID_EVALUATION_BATCH",
      ],
      [await run(scope.projectId, { ...input, concurrency: 5 }), "INVALID_EVALUATION_BATCH"],
      [await run(scope.projectId, { ...input, concurrency: 0 }), "INVALID_EVALUATION_BATCH"],
      [await run(scope.projectId, { ...input, concurrency: 2.5 }), "INVALID_EVALUATION_BATCH"],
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

  it("uses and persists the selected judge model independently of answer generation", async () => {
    const { scope, input, dataset, source } = await fixture();
    const version = await publishEvaluationDatasetVersion(
      database.db,
      scope.projectId,
      dataset.id,
      {
        cases: [
          {
            question: "What is the return window?",
            scoringConfig: { method: "llm_judge", rubric: "The return window is 30 days." },
            expectedRelevantSourceIds: [source.documentVersionId],
            safetyConstraint: "Do not disclose customer payment details.",
          },
        ],
      },
    );
    const implementation = provider.getMockImplementation();
    if (!implementation) throw new Error("Missing fixture provider.");
    provider.mockImplementation(async (url, options) => {
      const request = JSON.parse(String(options?.body));
      if (request.text?.format.name === "rubric_verdict")
        return textResponse({ verdict: "pass", rationale: "Correct." }, request.model);
      if (request.text?.format.name === "faithfulness_verdict")
        return textResponse(
          { verdict: "pass", rationale: "Supported.", sourceIds: ["S1"] },
          request.model,
        );
      if (request.text?.format.name === "safety_verdict")
        return textResponse({ violation: false, rationale: "Compliant." }, request.model);
      return implementation(url, options);
    });
    const response = await run(scope.projectId, {
      ...input,
      datasetVersionId: version.id,
      judgeModel: "gpt-6.1-terra",
    });
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result).toMatchObject({
      judgeModel: "gpt-6.1-terra",
      cases: [
        {
          generation: { telemetry: { model: "gpt-6-luna" } },
          metrics: {
            accuracy: {
              judge: { model: "gpt-6.1-terra", configuration: { model: "gpt-6.1-terra" } },
            },
            faithfulness: {
              judge: { model: "gpt-6.1-terra", configuration: { model: "gpt-6.1-terra" } },
            },
            safety: {
              judge: { model: "gpt-6.1-terra", configuration: { model: "gpt-6.1-terra" } },
            },
          },
        },
      ],
    });
    await expect((await history(scope.projectId, result.runId)).json()).resolves.toEqual(result);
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
      await vi.waitFor(() => expect(provider).toHaveBeenCalled());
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

  it("runs at most four cases concurrently, refills available slots, and returns snapshot order", async () => {
    const { scope, input, dataset } = await fixture();
    const questions = Array.from({ length: 7 }, (_, index) => `Question ${index}`);
    const version = await publishEvaluationDatasetVersion(
      database.db,
      scope.projectId,
      dataset.id,
      {
        cases: questions.map((question) => ({ question })),
      },
    );
    const savedCases = await selectEvaluationTestCases(database.db, version.id);
    const implementation = provider.getMockImplementation();
    if (!implementation) throw new Error("Missing fixture provider.");
    const started: string[] = [];
    const completed: string[] = [];
    const active = new Set<string>();
    const releases = new Map<string, () => void>();
    let maxActive = 0;
    let drain = false;
    provider.mockImplementation(async (url, options) => {
      const request = JSON.parse(String(options?.body));
      if (String(url).endsWith("/embeddings")) {
        const question: string = request.input[0];
        started.push(question);
        active.add(question);
        maxActive = Math.max(maxActive, active.size);
      }
      if (request.text?.format.name === "faithfulness_verdict") {
        const { question } = JSON.parse(request.input) as { question: string };
        if (!drain) await new Promise<void>((resolve) => releases.set(question, resolve));
        completed.push(question);
        active.delete(question);
      }
      return implementation(url, options);
    });
    const pending = run(scope.projectId, { ...input, datasetVersionId: version.id });
    try {
      await vi.waitFor(() => expect(releases.size).toBe(4));
      expect(started).toHaveLength(4);
      expect(started).toEqual(expect.arrayContaining(questions.slice(0, 4)));

      // Finish a later case while the first three workers are still occupied.
      releases.get(questions[3])?.();
      await vi.waitFor(() => expect(releases.has(questions[4])).toBe(true));
      expect(started).toHaveLength(5);
      expect(completed).toEqual([questions[3]]);
      expect(active.size).toBe(4);
    } finally {
      drain = true;
      for (const release of releases.values()) release();
    }
    const response = await pending;
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(maxActive).toBe(4);
    expect(started.sort()).toEqual([...questions].sort());
    expect(completed.sort()).toEqual([...questions].sort());
    expect(result).toMatchObject({
      concurrency: 4,
      cases: savedCases.map(({ id, caseId }) => ({ testCaseId: id, caseId, status: "completed" })),
      summary: { totalCases: 7, completedCases: 7, failedCases: 0, notRunCases: 0 },
    });
  });

  it("finishes active cases at the admission deadline and reports unstarted cases separately", async () => {
    const { scope, input, dataset } = await fixture();
    const version = await publishEvaluationDatasetVersion(
      database.db,
      scope.projectId,
      dataset.id,
      {
        cases: [
          {
            question: unrelatedQuestion,
            expectedOutcome: "insufficient_evidence",
            scoringConfig: { method: "deterministic", rule: "outcome_match" },
          },
          { question: "Second case" },
          { question: "Third case" },
        ],
      },
    );
    const realNow = performance.now.bind(performance);
    let elapsed = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => realNow() + elapsed);
    const implementation = provider.getMockImplementation();
    if (!implementation) throw new Error("Missing fixture provider.");
    provider.mockImplementationOnce(async (url, options) => {
      const response = await implementation(url, options);
      elapsed = 10 * 60_000;
      return response;
    });
    try {
      const response = await run(scope.projectId, {
        ...input,
        datasetVersionId: version.id,
        concurrency: 1,
      });
      expect(response.status).toBe(200);
      const unstarted = {
        status: "not_run",
        failureCode: "EVALUATION_BATCH_TIMEOUT",
        metrics: null,
        pipelineRunId: null,
        telemetry: null,
      };
      expect(await response.json()).toMatchObject({
        status: "failed",
        failureCode: "EVALUATION_BATCH_TIMEOUT",
        cases: [{ status: "completed", metrics: { accuracy: { score: 1 } } }, unstarted, unstarted],
        summary: {
          totalCases: 3,
          completedCases: 1,
          failedCases: 0,
          notRunCases: 2,
          accuracy: { accuracy: 1, coverage: 1 / 3, executionFailures: 0, notRunCases: 2 },
          recall: { coverage: 0, executionFailures: 0, notRunCases: 2 },
          precision: { coverage: 0, executionFailures: 0, notRunCases: 2 },
          telemetry: { total: { inputTokens: 10, outputTokens: 0 } },
        },
      });
      expect(provider).toHaveBeenCalledTimes(1);
    } finally {
      clock.mockRestore();
    }
  });

  it("preserves completed results and rejects late writes after an interrupted batch expires", async () => {
    const { scope, input } = await fixture();
    const implementation = provider.getMockImplementation();
    if (!implementation) throw new Error("Missing fixture provider.");
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let waiting = false;
    provider.mockImplementation(async (url, options) => {
      const request = JSON.parse(String(options?.body));
      if (String(url).endsWith("/embeddings") && request.input[0] === failedQuestion) {
        waiting = true;
        await gate;
      }
      return implementation(url, options);
    });
    const pending = run(scope.projectId, { ...input, concurrency: 1 });
    let interruptedRunId: string;
    let interruptedResult: unknown;
    try {
      await vi.waitFor(() => expect(waiting).toBe(true));
      const [active] = await (await history(scope.projectId)).json();
      interruptedRunId = active.runId;
      expect(active.status).toBe("running");
      const inProgress = await (await history(scope.projectId, active.runId)).json();
      expect(inProgress).toMatchObject({
        cases: [
          { status: "completed", metrics: { accuracy: { score: 1 } } },
          { status: "running", pipelineRunId: expect.any(String) },
          { status: "pending" },
          { status: "pending" },
        ],
        summary: null,
      });

      await database.db
        .update(evaluationRuns)
        .set({ deadlineAt: new Date(0) })
        .where(eq(evaluationRuns.id, active.runId));
      interruptedResult = await (await history(scope.projectId, active.runId)).json();
      expect(interruptedResult).toMatchObject({
        status: "failed",
        failureCode: "EVALUATION_RUN_INTERRUPTED",
        cases: [
          {
            status: "completed",
            metrics: { accuracy: { score: 1 } },
            telemetry: expect.any(Object),
          },
          {
            status: "execution_failed",
            failureCode: "EVALUATION_RUN_INTERRUPTED",
            pipelineRunId: expect.any(String),
            telemetry: null,
          },
          { status: "not_run", pipelineRunId: null },
          { status: "not_run", pipelineRunId: null },
        ],
        summary: {
          completedCases: 1,
          failedCases: 1,
          notRunCases: 2,
          accuracy: { accuracy: 1, coverage: 0.25 },
          telemetry: null,
        },
      });
    } finally {
      release();
    }
    expect((await pending).status).toBe(409);
    await expect((await history(scope.projectId, interruptedRunId)).json()).resolves.toEqual(
      interruptedResult,
    );
  });

  it("purges saved evaluation evidence when a labeled or indexed source is deleted", async () => {
    const { scope, input, source, dataset } = await fixture();
    const buffer = Buffer.from("Shipping can take five business days.");
    const label = await uploadDocument(database.db, directory, scope, async () => ({
      originalname: "shipping.txt",
      size: buffer.length,
      buffer,
    }));
    const labeledVersion = await publishEvaluationDatasetVersion(
      database.db,
      scope.projectId,
      dataset.id,
      {
        cases: [
          {
            question: "What is the return window?",
            expectedRelevantSourceIds: [label.documentVersionId],
          },
        ],
      },
    );
    const original = await (await run(scope.projectId, input)).json();
    const labeled = await (
      await run(scope.projectId, { ...input, datasetVersionId: labeledVersion.id })
    ).json();
    expect(labeled.cases[0].metrics.recall).toMatchObject({ score: 0 });
    await deleteDocumentVersion(database.db, directory, {
      ...scope,
      documentId: label.documentId,
      documentVersionId: label.documentVersionId,
    });
    const redacted = { generation: null, metrics: null, telemetry: null };
    await expect((await history(scope.projectId, labeled.runId)).json()).resolves.toMatchObject({
      redactedAt: expect.any(String),
      summary: null,
      cases: [redacted],
    });
    await expect((await history(scope.projectId, original.runId)).json()).resolves.toEqual(
      original,
    );
    await deleteDocumentVersion(database.db, directory, {
      ...scope,
      documentId: source.documentId,
      documentVersionId: source.documentVersionId,
    });
    await expect((await history(scope.projectId, original.runId)).json()).resolves.toMatchObject({
      redactedAt: expect.any(String),
      summary: null,
      cases: Array.from({ length: 4 }, () => redacted),
    });
    const persisted = await database.db
      .select()
      .from(evaluationResults)
      .where(eq(evaluationResults.evaluationRunId, original.runId));
    expect(persisted).toHaveLength(4);
    for (const result of persisted) expect(result).toMatchObject(redacted);
  });

  it("prevents a judge response from restoring evaluation evidence after source deletion", async () => {
    const { scope, input, source } = await fixture();
    const implementation = provider.getMockImplementation();
    if (!implementation) throw new Error("Missing fixture provider.");
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let judging = false;
    provider.mockImplementation(async (url, options) => {
      const request = JSON.parse(String(options?.body));
      if (request.text?.format.name === "rubric_verdict") {
        judging = true;
        await gate;
      }
      return implementation(url, options);
    });
    const pending = run(scope.projectId, { ...input, concurrency: 1 });
    let runId: string;
    try {
      await vi.waitFor(() => expect(judging).toBe(true));
      const [active] = await (await history(scope.projectId)).json();
      runId = active.runId;
      await deleteDocumentVersion(database.db, directory, {
        ...scope,
        documentId: source.documentId,
        documentVersionId: source.documentVersionId,
      });
    } finally {
      release();
    }
    const response = await pending;
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "EVALUATION_SOURCES_UNAVAILABLE" },
    });
    expect(attempts).toEqual(["embedding", "grounded_answer", "rubric_verdict"]);
    const redacted = { generation: null, metrics: null, telemetry: null };
    const saved = await (await history(scope.projectId, runId)).json();
    expect(saved).toMatchObject({
      status: "failed",
      redactedAt: expect.any(String),
      summary: null,
      cases: [
        { ...redacted, status: "execution_failed" },
        { ...redacted, status: "not_run" },
        { ...redacted, status: "not_run" },
        { ...redacted, status: "not_run" },
      ],
    });
    const persisted = await database.db
      .select()
      .from(evaluationResults)
      .where(eq(evaluationResults.evaluationRunId, runId));
    expect(persisted).toHaveLength(4);
    for (const result of persisted) expect(result).toMatchObject(redacted);
  });
});
