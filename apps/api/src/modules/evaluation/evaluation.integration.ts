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
  evaluationResultReviews,
  evaluationRuns,
  knowledgeBases,
  pipelineRuns,
  pipelineVersions,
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
import { selectExperimentDatasetVersion } from "../experiments/dataset.service.ts";
import { replaceExperimentPipelineVersions } from "../experiments/pipeline.service.ts";
import { createExperiment } from "../experiments/service.ts";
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

  async function experimentFixture(useFullDataset = false) {
    const saved = await fixture();
    const { db } = database;
    const { scope, dataset, pipeline, index, version } = saved;
    const datasetVersion = useFullDataset
      ? saved.datasetVersion
      : await publishEvaluationDatasetVersion(db, scope.projectId, dataset.id, {
          cases: [
            {
              question: unrelatedQuestion,
              expectedOutcome: "insufficient_evidence",
              scoringConfig: { method: "deterministic", rule: "outcome_match" },
              expectedRelevantSourceIds: [],
            },
          ],
        });
    const candidate = await publishPipelineVersion(db, scope.projectId, pipeline.id, {
      indexVersionId: index.id,
      topK: 5,
      minSimilarity: 0.5,
    });
    const experiment = await createExperiment(db, scope.projectId, { name: "Compare Top K" });
    await selectExperimentDatasetVersion(db, scope.projectId, experiment.id, {
      datasetVersionId: datasetVersion.id,
    });
    await replaceExperimentPipelineVersions(db, scope.projectId, experiment.id, {
      pipelineVersionIds: [version.id, candidate.id],
    });
    return {
      ...saved,
      datasetVersion,
      candidate,
      experiment,
      input: { ...saved.input, datasetVersionId: datasetVersion.id },
      path: `${database.baseUrl}/projects/${scope.projectId}/experiments/${experiment.id}`,
    };
  }

  function executeExperiment(path: string, input: object = {}) {
    return fetch(path + "/runs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
  }

  function experimentMetrics(path: string, executionId: string) {
    return fetch(`${path}/executions/${executionId}/metrics`);
  }

  function experimentCases(path: string, executionId: string) {
    return fetch(`${path}/executions/${executionId}/cases`);
  }

  it("aligns saved case results by exact dataset snapshot across every run in one execution", async () => {
    const { scope, source, datasetVersion, experiment, pipeline, index, version, path } =
      await experimentFixture(true);
    const alternative = await publishPipelineVersion(database.db, scope.projectId, pipeline.id, {
      indexVersionId: index.id,
      topK: 5,
      minSimilarity: -1,
    });
    await replaceExperimentPipelineVersions(database.db, scope.projectId, experiment.id, {
      pipelineVersionIds: [version.id, alternative.id],
    });
    const executed = await executeExperiment(path, { concurrency: 1 });
    expect(executed.status).toBe(200);
    const execution = await executed.json();
    const baseline = execution.runs.find(
      (run: { pipelineVersionId: string }) => run.pipelineVersionId === version.id,
    );
    const candidate = execution.runs.find(
      (run: { pipelineVersionId: string }) => run.pipelineVersionId === alternative.id,
    );
    provider.mockClear();
    const response = await experimentCases(path, execution.experimentExecutionId);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const matrix = await response.json();
    expect(matrix).toMatchObject({
      experimentId: experiment.id,
      experimentExecutionId: execution.experimentExecutionId,
      datasetVersionId: datasetVersion.id,
      runs: execution.runs,
    });
    const cases = await selectEvaluationTestCases(database.db, datasetVersion.id);
    expect(matrix.cases).toHaveLength(cases.length);
    for (const [position, testCase] of cases.entries()) {
      expect(matrix.cases[position]).toMatchObject({
        testCaseId: testCase.id,
        caseId: testCase.caseId,
        position,
        question: testCase.question,
        category: testCase.category,
      });
      expect(Object.keys(matrix.cases[position].results).sort()).toEqual(
        [baseline.runId, candidate.runId].sort(),
      );
    }
    for (const run of execution.runs) {
      const detail = await (await history(scope.projectId, run.runId)).json();
      for (const testCase of matrix.cases) {
        const saved = detail.cases.find(
          (item: { testCaseId: string }) => item.testCaseId === testCase.testCaseId,
        );
        const result = testCase.results[run.runId];
        expect(result).toMatchObject({
          resultId: saved.id,
          pipelineRunId: saved.pipelineRunId,
          status: saved.status,
          failureCode: saved.failureCode,
        });
        if (saved.metrics) {
          for (const name of ["accuracy", "recall", "precision", "faithfulness"]) {
            expect(result.metrics[name]).toEqual({
              status: saved.metrics[name].status,
              score: saved.metrics[name].score,
            });
          }
          expect(result.metrics.safety).toEqual({
            status: saved.metrics.safety.status,
            violation: saved.metrics.safety.violation,
          });
        } else {
          expect(result.metrics).toBeNull();
        }
        expect(result).not.toHaveProperty("generation");
        expect(result).not.toHaveProperty("telemetry");
      }
    }
    expect(matrix.cases[1].results[baseline.runId]).toMatchObject({
      status: "execution_failed",
      metrics: null,
    });
    expect(matrix.cases[2].results[baseline.runId].metrics.accuracy).toEqual({
      status: "scored",
      score: 1,
    });
    expect(matrix.cases[2].results[candidate.runId].metrics.accuracy).toEqual({
      status: "scored",
      score: 0,
    });
    expect(matrix.cases[3].results[baseline.runId].metrics.accuracy).toEqual({
      status: "scorer_failed",
      score: null,
    });
    expect(provider).not.toHaveBeenCalled();

    const unknown = await experimentCases(path, randomUUID());
    expect(unknown.status).toBe(404);
    expect((await experimentCases(path, "invalid")).status).toBe(400);
    const other = await createExperiment(database.db, scope.projectId, {
      name: "Other experiment",
    });
    const otherPath = `${database.baseUrl}/projects/${scope.projectId}/experiments/${other.id}`;
    expect((await experimentCases(otherPath, execution.experimentExecutionId)).status).toBe(404);
    const [foreign] = await database.db.insert(projects).values({ name: "Foreign" }).returning();
    const foreignPath = `${database.baseUrl}/projects/${foreign.id}/experiments/${experiment.id}`;
    expect((await experimentCases(foreignPath, execution.experimentExecutionId)).status).toBe(404);

    await replaceExperimentPipelineVersions(database.db, scope.projectId, experiment.id, {
      pipelineVersionIds: [alternative.id],
    });
    const retry = await executeExperiment(path);
    expect(retry.status).toBe(200);
    provider.mockClear();
    expect(await (await experimentCases(path, execution.experimentExecutionId)).json()).toEqual(
      matrix,
    );
    await deleteDocumentVersion(database.db, directory, {
      ...scope,
      documentId: source.documentId,
      documentVersionId: source.documentVersionId,
    });
    const redacted = await (await experimentCases(path, execution.experimentExecutionId)).json();
    expect(redacted.cases).toHaveLength(cases.length);
    for (const testCase of redacted.cases) {
      expect(testCase.results[baseline.runId].metrics).toBeNull();
      expect(testCase.results[candidate.runId].metrics).toBeNull();
    }
    expect(
      redacted.runs.every((run: { redactedAt: string | null }) => run.redactedAt !== null),
    ).toBe(true);
    expect(provider).not.toHaveBeenCalled();
  });

  function experimentComparison(path: string, executionId: string, baselineRunId?: string) {
    const url = new URL(`${path}/executions/${executionId}/comparison`);
    if (baselineRunId !== undefined) url.searchParams.set("baselineRunId", baselineRunId);
    return fetch(url);
  }

  function exportResults(path: string, executionId: string, baselineRunId: string, format: string) {
    const params = new URLSearchParams({ format, baselineRunId });
    return fetch(`${path}/executions/${executionId}/export?${params}`);
  }

  it("preserves judge verdicts and applies one current human review per result and metric", async () => {
    const { path, scope, source } = await experimentFixture(true);
    const execution = await (await executeExperiment(path)).json();
    const [candidate, baseline] = execution.runs;
    const id = execution.experimentExecutionId;
    const original = await (await history(scope.projectId, candidate.runId)).json();
    const [first, failed, deterministic, scorerFailed] = original.cases;
    provider.mockClear();
    const endpoint = `${database.baseUrl}/projects/${scope.projectId}/evaluations/${candidate.runId}/results`;
    const correction = { verdict: "fail", reason: "The claim lacks support." };
    function review(resultId: string, metric: string, body: object = correction, base = endpoint) {
      return fetch(`${base}/${resultId}/reviews/${metric}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    }
    for (const body of [
      { verdict: "fail", reason: " " },
      { verdict: "unknown", reason: "bad" },
      { ...correction, score: 1 },
    ]) {
      expect((await review(first.id, "accuracy", body)).status).toBe(400);
    }
    expect((await review(first.id, "recall")).status).toBe(400);
    expect(
      (
        await review(
          first.id,
          "accuracy",
          correction,
          endpoint.replace(scope.projectId, randomUUID()),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await review(
          first.id,
          "accuracy",
          correction,
          endpoint.replace(candidate.runId, baseline.runId),
        )
      ).status,
    ).toBe(404);
    expect((await review(failed.id, "accuracy")).status).toBe(409);
    expect((await review(deterministic.id, "accuracy")).status).toBe(409);
    expect((await review(deterministic.id, "faithfulness")).status).toBe(409);
    expect((await review(scorerFailed.id, "accuracy")).status).toBe(409);
    expect((await review(scorerFailed.id, "safety")).status).toBe(409);
    const created = await review(first.id, "faithfulness", {
      verdict: "pass",
      reason: "Confirmed.",
    });
    expect(created.status).toBe(200);
    const saved = await (await review(first.id, "faithfulness")).json();
    expect(saved).toMatchObject({
      ...correction,
      metric: "faithfulness",
      evaluationResultId: first.id,
    });
    expect(await (await review(first.id, "faithfulness")).json()).toEqual(saved);
    for (const metric of ["accuracy", "safety"]) {
      expect((await review(first.id, metric)).status).toBe(200);
    }
    expect(
      await database.db.$count(
        evaluationResultReviews,
        eq(evaluationResultReviews.evaluationResultId, first.id),
      ),
    ).toBe(3);
    const detail = await (await history(scope.projectId, candidate.runId)).json();
    expect(detail.cases[0].metrics).toEqual(first.metrics);
    expect(detail.cases[0].reviews.faithfulness).toEqual({
      ...correction,
      updatedAt: saved.updatedAt,
    });
    expect(detail.cases[1].reviews).toEqual({});
    expect(detail.summary.accuracy).toEqual(original.summary.accuracy);
    expect(detail.summary.faithfulness).toEqual(original.summary.faithfulness);
    expect(detail.summary.safety).toEqual(original.summary.safety);
    expect(detail.summary.reviewed).toMatchObject({
      accuracy: { accuracy: 0.5, eligibleCases: 1, reviewedCases: 1, reviewCoverage: 1 },
      faithfulness: { faithfulness: 0.5, eligibleCases: 2, reviewedCases: 1, reviewCoverage: 0.5 },
      safety: { violationRate: 1, eligibleCases: 1, reviewedCases: 1, reviewCoverage: 1 },
    });
    const comparison = await (await experimentComparison(path, id, baseline.runId)).json();
    expect(comparison.runs[0].summary).toEqual(detail.summary);
    expect(comparison.runs[1].summary.reviewed.faithfulness).toMatchObject({
      faithfulness: 1,
      reviewedCases: 0,
    });
    expect(comparison.runs[0].deltaFromBaseline).toMatchObject({
      accuracy: 0,
      faithfulness: 0,
      safetyViolationRate: 0,
      reviewed: { accuracy: -0.5, faithfulness: -0.5, safetyViolationRate: 1 },
    });
    const matrix = await (await experimentCases(path, id)).json();
    expect(matrix.cases[0].results[candidate.runId].reviewVerdicts).toEqual({
      accuracy: "fail",
      faithfulness: "fail",
      safety: "fail",
    });
    expect(matrix.cases[0].results[baseline.runId].reviewVerdicts).toEqual({});
    const json = await (await exportResults(path, id, baseline.runId, "json")).json();
    expect(json.runs[0].cases[0].reviews).toEqual(detail.cases[0].reviews);
    expect(json.runs[0].summary.reviewed).toEqual(detail.summary.reviewed);
    const csv = await (await exportResults(path, id, baseline.runId, "csv")).text();
    expect(csv).toContain("faithfulnessReviewReason");
    expect(csv).toContain(correction.reason);
    expect(csv).toContain(saved.updatedAt);
    await deleteDocumentVersion(database.db, directory, {
      ...scope,
      documentId: source.documentId,
      documentVersionId: source.documentVersionId,
    });
    expect(
      await database.db.$count(
        evaluationResultReviews,
        eq(evaluationResultReviews.evaluationResultId, first.id),
      ),
    ).toBe(0);
    expect((await review(first.id, "faithfulness")).status).toBe(409);
    expect(await (await exportResults(path, id, baseline.runId, "csv")).text()).not.toContain(
      correction.reason,
    );
    expect(provider).not.toHaveBeenCalled();
  });

  it("exports one saved comparison with full JSON results and one CSV row per run and case", async () => {
    const { path, scope, source, experiment } = await experimentFixture(true);
    const execution = await (await executeExperiment(path)).json();
    const { experimentExecutionId: id, runs } = execution;
    const baseline = runs[1].runId;
    provider.mockClear();
    const comparison = await (await experimentComparison(path, id, baseline)).json();
    const json = await exportResults(path, id, baseline, "json");
    expect(json.status).toBe(200);
    expect(json.headers.get("content-type")).toContain("application/json");
    expect(json.headers.get("content-disposition")).toBe(
      `attachment; filename=experiment-${id}.json`,
    );
    expect(json.headers.get("cache-control")).toBe("no-store");
    const report = await json.json();
    expect(report).toMatchObject(comparison);
    for (const run of report.runs) {
      const saved = await (await history(scope.projectId, run.runId)).json();
      expect(run.cases).toMatchObject(saved.cases);
      expect(run.cases.map((item: { position: number }) => item.position)).toEqual([0, 1, 2, 3]);
      expect(run.cases[0]).toMatchObject({
        question: "What is the return window?",
        generation: { answer, citations: [{ sourceId: "S1" }] },
        metrics: { accuracy: { score: 1 }, safety: { violation: false } },
      });
    }

    const csv = await exportResults(path, id, baseline, "csv");
    expect(csv.status).toBe(200);
    expect(csv.headers.get("content-type")).toContain("text/csv");
    expect(csv.headers.get("content-disposition")).toBe(
      `attachment; filename=experiment-${id}.csv`,
    );
    expect(csv.headers.get("cache-control")).toBe("no-store");
    const [header, ...rows] = (await csv.text()).trimEnd().split("\r\n");
    expect(rows).toHaveLength(8);
    const columns = header.split(",");
    const cell = (row: number, name: string) => rows[row].split(",")[columns.indexOf(name)];
    expect(cell(0, "baselineRunId")).toBe(`"${baseline}"`);
    expect(cell(0, "errorRate")).toBe("0.25");
    expect(cell(0, "attemptedCases")).toBe("4");
    expect(cell(0, "failedCases")).toBe("1");
    expect(cell(0, "notRunCases")).toBe("0");
    expect(cell(0, "errorRateCoverage")).toBe("1");
    expect(cell(0, "errorRateDeltaFromBaseline")).toBe("0");
    expect(cell(0, "scorerFailures")).toBe("1");
    expect(cell(4, "errorRateDeltaFromBaseline")).toBe("");
    expect(cell(0, "p50PipelineLatencyMs")).toBe(
      String(report.runs[0].summary.pipelineLatency.p50Ms),
    );
    expect(cell(0, "p95PipelineLatencyMs")).toBe(
      String(report.runs[0].summary.pipelineLatency.p95Ms),
    );
    expect(cell(0, "latencyMeasuredCases")).toBe("3");
    expect(cell(0, "p95DeltaFromBaselineMs")).toBe(
      String(report.runs[0].deltaFromBaseline.p95PipelineLatencyMs),
    );
    expect(cell(4, "p50DeltaFromBaselineMs")).toBe("");
    expect(cell(0, "answer")).toBe(`"${answer}"`);
    expect(cell(0, "safetyViolation")).toBe("false");
    expect(cell(1, "failureCode")).toBe('"GENERATION_INVALID_RESPONSE"');
    expect(cell(1, "accuracy")).toBe("");
    expect(cell(2, "recallStatus")).toBe('"unscored"');
    expect(cell(3, "accuracyStatus")).toBe('"scorer_failed"');
    expect(cell(4, "evaluationRunId")).toBe(`"${report.runs[1].runId}"`);
    expect((await exportResults(path, id, baseline, "xml")).status).toBe(400);
    expect((await exportResults(path, id, "bad", "json")).status).toBe(400);
    expect((await exportResults(path, id, randomUUID(), "csv")).status).toBe(404);
    expect((await exportResults(path, randomUUID(), baseline, "json")).status).toBe(404);
    const foreignPath = `${database.baseUrl}/projects/${randomUUID()}/experiments/${experiment.id}`;
    expect((await exportResults(foreignPath, id, baseline, "csv")).status).toBe(404);

    await deleteDocumentVersion(database.db, directory, {
      ...scope,
      documentId: source.documentId,
      documentVersionId: source.documentVersionId,
    });
    const redacted = await (await exportResults(path, id, baseline, "json")).json();
    for (const run of redacted.runs) {
      expect(run.summary).toBeNull();
      for (const item of run.cases) {
        expect(item).toMatchObject({ generation: null, telemetry: null, metrics: null });
      }
    }
    const redactedCsv = await (await exportResults(path, id, baseline, "csv")).text();
    expect(redactedCsv).not.toContain(answer);
    expect(redactedCsv).not.toContain("The return window matches.");
    const [redactedHeader, firstRow] = redactedCsv.split("\r\n");
    expect(firstRow.split(",")[redactedHeader.split(",").indexOf("errorRate")]).toBe("");
    expect(provider).not.toHaveBeenCalled();
  });

  it("compares three immutable pipeline configurations against either selected baseline", async () => {
    const { scope, source, datasetVersion, experiment, pipeline, index, version, candidate, path } =
      await experimentFixture(true);
    const third = await publishPipelineVersion(database.db, scope.projectId, pipeline.id, {
      indexVersionId: index.id,
      topK: 5,
      minSimilarity: -1,
    });
    await replaceExperimentPipelineVersions(database.db, scope.projectId, experiment.id, {
      pipelineVersionIds: [version.id, candidate.id, third.id],
    });
    const executed = await executeExperiment(path, { concurrency: 1 });
    expect(executed.status).toBe(200);
    const execution = await executed.json();
    const baseline = execution.runs.find(
      (run: { pipelineVersionId: string }) => run.pipelineVersionId === version.id,
    );
    const candidateRun = execution.runs.find(
      (run: { pipelineVersionId: string }) => run.pipelineVersionId === candidate.id,
    );
    const thirdRun = execution.runs.find(
      (run: { pipelineVersionId: string }) => run.pipelineVersionId === third.id,
    );
    provider.mockClear();
    const response = await experimentComparison(
      path,
      execution.experimentExecutionId,
      baseline.runId,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const compared = await response.json();
    expect(compared).toMatchObject({
      experimentId: experiment.id,
      experimentExecutionId: execution.experimentExecutionId,
      datasetVersionId: datasetVersion.id,
      baselineRunId: baseline.runId,
    });
    expect(compared.runs).toHaveLength(3);
    const base = compared.runs.find((run: { runId: string }) => run.runId === baseline.runId);
    const equal = compared.runs.find((run: { runId: string }) => run.runId === candidateRun.runId);
    const different = compared.runs.find((run: { runId: string }) => run.runId === thirdRun.runId);
    expect(base).toMatchObject({
      ...baseline,
      pipelineName: pipeline.name,
      version: version.version,
      configuration: version.configuration,
      changedConfigurationSections: [],
      deltaFromBaseline: null,
    });
    expect(equal).toMatchObject({
      ...candidateRun,
      configuration: candidate.configuration,
      changedConfigurationSections: ["retrieval"],
      deltaFromBaseline: {
        accuracy: 0,
        recall: 0,
        precision: 0,
        faithfulness: 0,
        safetyViolationRate: 0,
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
      },
    });
    expect(different).toMatchObject({
      ...thirdRun,
      configuration: third.configuration,
      changedConfigurationSections: ["retrieval"],
      summary: {
        accuracy: { accuracy: 0.5 },
        precision: { precision: 2 / 3, coverage: 0.75 },
        faithfulness: { faithfulness: 1, coverage: 0.75 },
      },
      deltaFromBaseline: {
        accuracy: -0.5,
        errorRate: 0,
        recall: 0,
        faithfulness: 0,
        safetyViolationRate: 0,
        coverage: { accuracy: 0, precision: 0.25, faithfulness: 0.25 },
        inputTokens: 200,
        outputTokens: 40,
      },
    });
    expect(different.deltaFromBaseline.precision).toBeCloseTo(-1 / 3);
    expect(base.summary.pipelineLatency).toMatchObject({ measuredCases: 3, coverage: 0.75 });
    const baseDetail = await (await history(scope.projectId, baseline.runId)).json();
    const latencies = baseDetail.cases
      .filter((item: { status: string }) => item.status === "completed")
      .map(
        (item: { telemetry: { pipeline: { latencyMs: number } } }) =>
          item.telemetry.pipeline.latencyMs,
      )
      .sort((a: number, b: number) => a - b);
    expect(base.summary.pipelineLatency.p50Ms).toBe(latencies[1]);
    expect(base.summary.pipelineLatency.p95Ms).toBeCloseTo(
      latencies[1] + 0.9 * (latencies[2] - latencies[1]),
    );
    expect(different.deltaFromBaseline.p50PipelineLatencyMs).toBe(
      different.summary.pipelineLatency.p50Ms - base.summary.pipelineLatency.p50Ms,
    );
    expect(different.deltaFromBaseline.p95PipelineLatencyMs).toBe(
      different.summary.pipelineLatency.p95Ms - base.summary.pipelineLatency.p95Ms,
    );
    expect(different.deltaFromBaseline.averagePipelineLatencyMs).toBe(
      different.summary.pipelineLatency.averageMs - base.summary.pipelineLatency.averageMs,
    );
    expect(different.deltaFromBaseline.estimatedCostUsd).toBeGreaterThan(0);
    expect(different.deltaFromBaseline.estimatedCostUsd).toBeCloseTo(
      different.summary.telemetry.total.estimatedCost.amount -
        base.summary.telemetry.total.estimatedCost.amount,
      12,
    );
    const metrics = await (await experimentMetrics(path, execution.experimentExecutionId)).json();
    for (const run of compared.runs) {
      const aggregated = metrics.runs.find((item: { runId: string }) => item.runId === run.runId);
      expect(run.summary).toEqual(aggregated.summary);
    }
    const reversed = await (
      await experimentComparison(path, execution.experimentExecutionId, thirdRun.runId)
    ).json();
    expect(reversed.baselineRunId).toBe(thirdRun.runId);
    expect(
      reversed.runs.find((run: { runId: string }) => run.runId === thirdRun.runId)
        .deltaFromBaseline,
    ).toBeNull();
    expect(
      reversed.runs.find((run: { runId: string }) => run.runId === baseline.runId)
        .deltaFromBaseline,
    ).toMatchObject({
      accuracy: 0.5,
      inputTokens: -200,
      outputTokens: -40,
    });
    expect(provider).not.toHaveBeenCalled();

    await replaceExperimentPipelineVersions(database.db, scope.projectId, experiment.id, {
      pipelineVersionIds: [third.id],
    });
    const repeated = await executeExperiment(path);
    expect(repeated.status).toBe(200);
    const retry = await repeated.json();
    provider.mockClear();
    const single = await (
      await experimentComparison(path, retry.experimentExecutionId, retry.runs[0].runId)
    ).json();
    expect(single.runs).toHaveLength(1);
    expect(single.runs[0].deltaFromBaseline).toBeNull();
    expect(
      await (
        await experimentComparison(path, execution.experimentExecutionId, baseline.runId)
      ).json(),
    ).toEqual(compared);
    const wrongExecution = await experimentComparison(
      path,
      execution.experimentExecutionId,
      retry.runs[0].runId,
    );
    expect(wrongExecution.status).toBe(404);
    expect(await wrongExecution.json()).toMatchObject({
      error: { code: "EXPERIMENT_BASELINE_RUN_NOT_FOUND" },
    });
    for (const invalidId of [undefined, "invalid"]) {
      const invalid = await experimentComparison(path, execution.experimentExecutionId, invalidId);
      expect(invalid.status).toBe(400);
      expect(await invalid.json()).toMatchObject({
        error: { code: "INVALID_EXPERIMENT_BASELINE_RUN_ID" },
      });
    }
    const [foreign] = await database.db.insert(projects).values({ name: "Foreign" }).returning();
    const foreignPath = `${database.baseUrl}/projects/${foreign.id}/experiments/${experiment.id}`;
    expect(
      (await experimentComparison(foreignPath, execution.experimentExecutionId, baseline.runId))
        .status,
    ).toBe(404);
    expect(provider).not.toHaveBeenCalled();

    await deleteDocumentVersion(database.db, directory, {
      ...scope,
      documentId: source.documentId,
      documentVersionId: source.documentVersionId,
    });
    const redacted = await (
      await experimentComparison(path, execution.experimentExecutionId, baseline.runId)
    ).json();
    expect(redacted.runs).toHaveLength(3);
    for (const run of redacted.runs) {
      expect(run).toMatchObject({
        summary: null,
        deltaFromBaseline: null,
        redactedAt: expect.any(String),
      });
    }
    expect(provider).not.toHaveBeenCalled();
  });

  it("aggregates only the selected execution's saved results using the same scoring rules as run history", async () => {
    const { scope, source, datasetVersion, candidate, experiment, path } =
      await experimentFixture(true);
    const response = await executeExperiment(path, { concurrency: 1 });
    expect(response.status).toBe(200);
    const execution = await response.json();
    provider.mockClear();
    const metricsResponse = await experimentMetrics(path, execution.experimentExecutionId);
    expect(metricsResponse.status).toBe(200);
    expect(metricsResponse.headers.get("cache-control")).toBe("no-store");
    const metrics = await metricsResponse.json();
    expect(metrics).toMatchObject({
      experimentId: experiment.id,
      experimentExecutionId: execution.experimentExecutionId,
      datasetVersionId: datasetVersion.id,
    });
    expect(metrics.runs).toHaveLength(2);
    for (const run of metrics.runs) {
      const detail = await (await history(scope.projectId, run.runId)).json();
      expect(run).toMatchObject({
        pipelineVersionId: detail.pipelineVersionId,
        indexVersionId: detail.indexVersionId,
        datasetVersionId: detail.datasetVersionId,
        judgeModel: detail.judgeModel,
        summary: {
          totalCases: 4,
          completedCases: 3,
          failedCases: 1,
          notRunCases: 0,
          errorRate: { rate: 0.25, attemptedCases: 4, coverage: 1 },
          scorerFailures: 1,
          accuracy: { accuracy: 1, coverage: 0.5, scorerFailures: 1, executionFailures: 1 },
          recall: { recall: 1, coverage: 0.5, topK: detail.topK },
          precision: { precision: 1, coverage: 0.5, topK: detail.topK },
          faithfulness: { faithfulness: 1, coverage: 0.5 },
          safety: { violationRate: 0, coverage: 0.25 },
          telemetry: {
            pipeline: { inputTokens: 340, outputTokens: 60 },
            judges: { inputTokens: 500, outputTokens: 100 },
            total: { inputTokens: 840, outputTokens: 160 },
          },
        },
      });
      expect(run.summary).toEqual(detail.summary);
      expect(run).not.toHaveProperty("cases");
    }
    expect(provider).not.toHaveBeenCalled();

    await replaceExperimentPipelineVersions(database.db, scope.projectId, experiment.id, {
      pipelineVersionIds: [candidate.id],
    });
    const repeated = await executeExperiment(path, { judgeModel: "gpt-6.1-terra" });
    expect(repeated.status).toBe(200);
    const retry = await repeated.json();
    provider.mockClear();
    const later = await (await experimentMetrics(path, retry.experimentExecutionId)).json();
    expect(later.runs).toHaveLength(1);
    expect(later.runs[0]).toMatchObject({
      pipelineVersionId: candidate.id,
      judgeModel: "gpt-6.1-terra",
    });
    expect(await (await experimentMetrics(path, execution.experimentExecutionId)).json()).toEqual(
      metrics,
    );

    const invalid = await experimentMetrics(path, "invalid");
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({
      error: { code: "INVALID_EXPERIMENT_EXECUTION_ID" },
    });
    const missing = await experimentMetrics(path, randomUUID());
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({
      error: { code: "EXPERIMENT_EXECUTION_NOT_FOUND" },
    });
    const unrelated = await createExperiment(database.db, scope.projectId, {
      name: "Unrelated comparison",
    });
    const unrelatedPath = `${database.baseUrl}/projects/${scope.projectId}/experiments/${unrelated.id}`;
    expect((await experimentMetrics(unrelatedPath, execution.experimentExecutionId)).status).toBe(
      404,
    );
    const [foreign] = await database.db.insert(projects).values({ name: "Foreign" }).returning();
    const foreignPath = `${database.baseUrl}/projects/${foreign.id}/experiments/${experiment.id}`;
    expect((await experimentMetrics(foreignPath, execution.experimentExecutionId)).status).toBe(
      404,
    );
    expect(provider).not.toHaveBeenCalled();

    await deleteDocumentVersion(database.db, directory, {
      ...scope,
      documentId: source.documentId,
      documentVersionId: source.documentVersionId,
    });
    const redacted = await (await experimentMetrics(path, execution.experimentExecutionId)).json();
    expect(redacted.runs).toHaveLength(2);
    for (const run of redacted.runs) {
      expect(run).toMatchObject({ summary: null, redactedAt: expect.any(String) });
    }
    expect(provider).not.toHaveBeenCalled();
  });

  it("executes the selected versions against one dataset and groups repeated comparison runs", async () => {
    const { scope, datasetVersion, version, candidate, experiment, path, input } =
      await experimentFixture();
    const response = await executeExperiment(path, { concurrency: 2, judgeModel: "gpt-6.1-terra" });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const result = await response.json();
    expect(response.headers.get("experiment-execution-id")).toBe(result.experimentExecutionId);
    expect(result).toMatchObject({
      experimentId: experiment.id,
      experimentExecutionId: expect.any(String),
      datasetVersionId: datasetVersion.id,
    });
    expect(result.runs).toHaveLength(2);
    expect(provider).toHaveBeenCalledTimes(2);
    for (const [pipelineVersionId, topK] of [
      [version.id, 1],
      [candidate.id, 5],
    ] as const) {
      const metadata = result.runs.find(
        (item: { pipelineVersionId: string }) => item.pipelineVersionId === pipelineVersionId,
      );
      expect(metadata).toMatchObject({
        experimentId: experiment.id,
        experimentExecutionId: result.experimentExecutionId,
        datasetVersionId: datasetVersion.id,
        pipelineVersionId,
        topK,
        concurrency: 2,
        judgeModel: "gpt-6.1-terra",
        status: "completed",
      });
      const detail = await (await history(scope.projectId, metadata.runId)).json();
      expect(detail).toMatchObject({
        ...metadata,
        cases: [
          {
            status: "completed",
            generation: { status: "insufficient_evidence" },
            metrics: { accuracy: { score: 1 } },
          },
        ],
      });
    }
    expect(new Set(result.runs.map((item: { deadlineAt: string }) => item.deadlineAt)).size).toBe(
      1,
    );
    const locked = await (await fetch(path)).json();
    expect(locked.datasetVersionId).toBe(datasetVersion.id);
    expect(locked.datasetVersionLockedAt).toEqual(expect.any(String));
    const retried = await executeExperiment(path, { concurrency: 1 });
    expect(retried.status).toBe(200);
    const retry = await retried.json();
    expect(retry.experimentExecutionId).not.toBe(result.experimentExecutionId);
    expect(retry.runs).toHaveLength(2);
    expect((await (await fetch(path)).json()).datasetVersionLockedAt).toBe(
      locked.datasetVersionLockedAt,
    );
    const standalone = await run(scope.projectId, input);
    expect(standalone.status).toBe(200);
    const independent = await standalone.json();
    expect(independent).toMatchObject({ experimentId: null, experimentExecutionId: null });
    const listed = await (await fetch(path + "/runs")).json();
    expect(listed).toHaveLength(4);
    expect(listed).toEqual(expect.arrayContaining([...result.runs, ...retry.runs]));
    expect(await (await history(scope.projectId)).json()).toHaveLength(5);

    expect((await fetch(path, { method: "DELETE" })).status).toBe(204);
    expect(
      await database.db.$count(evaluationRuns, eq(evaluationRuns.experimentId, experiment.id)),
    ).toBe(0);
    expect((await history(scope.projectId, independent.runId)).status).toBe(200);
    for (const { runId } of listed) {
      expect((await history(scope.projectId, runId)).status).toBe(404);
      expect(
        await database.db.$count(evaluationResults, eq(evaluationResults.evaluationRunId, runId)),
      ).toBe(0);
    }
  });

  it("admits every selected run atomically and executes sequentially under the shared batch guard", async () => {
    const { scope, version, candidate, path, input } = await experimentFixture();
    let firstStatusWhenSecondStarted: string | undefined;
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
    const accepted = executeExperiment(path, { concurrency: 4 });
    try {
      await vi.waitFor(() => expect(provider).toHaveBeenCalledTimes(1));
      const active = await (await fetch(path + "/runs")).json();
      expect(active).toHaveLength(2);
      const first = active.find(
        (item: { pipelineVersionId: string }) => item.pipelineVersionId === version.id,
      );
      const second = active.find(
        (item: { pipelineVersionId: string }) => item.pipelineVersionId === candidate.id,
      );
      expect(first.status).toBe("running");
      expect(second.status).toBe("running");
      expect(await (await history(scope.projectId, first.runId)).json()).toMatchObject({
        cases: [{ status: "running" }],
      });
      expect(await (await history(scope.projectId, second.runId)).json()).toMatchObject({
        cases: [{ status: "pending", pipelineRunId: null }],
      });
      const activeCases = await (await experimentCases(path, first.experimentExecutionId)).json();
      expect(activeCases.cases).toHaveLength(1);
      expect(activeCases.cases[0].results[first.runId]).toMatchObject({
        status: "running",
        metrics: null,
      });
      expect(activeCases.cases[0].results[second.runId]).toMatchObject({
        status: "pending",
        metrics: null,
      });
      const activeMetrics = await (
        await experimentMetrics(path, first.experimentExecutionId)
      ).json();
      expect(activeMetrics.runs).toHaveLength(2);
      for (const run of activeMetrics.runs) {
        expect(run).toMatchObject({ status: "running", summary: null });
      }
      const activeComparison = await (
        await experimentComparison(path, first.experimentExecutionId, first.runId)
      ).json();
      const activeExport = await (
        await exportResults(path, first.experimentExecutionId, first.runId, "json")
      ).json();
      expect(activeExport.runs).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            runId: first.runId,
            summary: null,
            cases: [expect.objectContaining({ status: "running" })],
          }),
          expect.objectContaining({
            runId: second.runId,
            summary: null,
            cases: [expect.objectContaining({ status: "pending" })],
          }),
        ]),
      );
      expect(activeComparison.runs).toHaveLength(2);
      for (const run of activeComparison.runs) {
        expect(run).toMatchObject({ status: "running", summary: null, deltaFromBaseline: null });
      }
      for (const busy of [await run(scope.projectId, input), await executeExperiment(path)]) {
        expect(busy.status).toBe(409);
        expect(await busy.json()).toMatchObject({ error: { code: "EVALUATION_BATCH_BUSY" } });
      }
      const locked = await fetch(path + "/dataset-version", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ datasetVersionId: null }),
      });
      expect(locked.status).toBe(409);
      expect(await locked.json()).toMatchObject({
        error: { code: "EXPERIMENT_DATASET_VERSION_LOCKED" },
      });
      const changed = await fetch(path + "/pipeline-versions", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pipelineVersionIds: [candidate.id] }),
      });
      expect(changed.status).toBe(200);
      provider.mockImplementationOnce(async (url, options) => {
        const saved = await (await history(scope.projectId, first.runId)).json();
        firstStatusWhenSecondStarted = saved.status;
        return implementation(url, options);
      });
    } finally {
      release();
    }
    const response = await accepted;
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      runs: [
        expect.objectContaining({ status: "completed" }),
        expect.objectContaining({ status: "completed" }),
      ],
    });
    expect(provider).toHaveBeenCalledTimes(2);
    expect(firstStatusWhenSecondStarted).toBe("completed");
    const next = await executeExperiment(path);
    expect(next.status).toBe(200);
    expect(await next.json()).toMatchObject({
      runs: [expect.objectContaining({ pipelineVersionId: candidate.id })],
    });
  });

  it("rejects invalid experiment admission before provider calls, including rollback of prepared runs", async () => {
    const { scope, experiment, datasetVersion, candidate, path } = await experimentFixture();
    const foreign = await database.db.insert(projects).values({ name: "Foreign" }).returning();
    const foreignPath = `${database.baseUrl}/projects/${foreign[0].id}/experiments/${experiment.id}`;
    const wrongProject = await executeExperiment(foreignPath);
    expect(wrongProject.status).toBe(404);
    expect((await fetch(foreignPath + "/runs")).status).toBe(404);
    for (const invalid of [
      { concurrency: 5 },
      { judgeModel: "unknown" },
      { datasetVersionId: datasetVersion.id },
    ]) {
      const response = await executeExperiment(path, invalid);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "INVALID_EXPERIMENT_EXECUTION" },
      });
    }
    const draft = await createExperiment(database.db, scope.projectId, { name: "Draft" });
    const draftPath = `${database.baseUrl}/projects/${scope.projectId}/experiments/${draft.id}`;
    const noDataset = await executeExperiment(draftPath);
    expect(noDataset.status).toBe(409);
    expect(await noDataset.json()).toMatchObject({
      error: { code: "EXPERIMENT_DATASET_REQUIRED" },
    });
    await selectExperimentDatasetVersion(database.db, scope.projectId, draft.id, {
      datasetVersionId: datasetVersion.id,
    });
    const noPipelines = await executeExperiment(draftPath);
    expect(noPipelines.status).toBe(409);
    expect(await noPipelines.json()).toMatchObject({
      error: { code: "EXPERIMENT_PIPELINES_REQUIRED" },
    });

    await database.db
      .update(pipelineVersions)
      .set({ configuration: {} })
      .where(eq(pipelineVersions.id, candidate.id));
    const invalidVersion = await executeExperiment(path);
    expect(invalidVersion.status).toBe(409);
    expect(await invalidVersion.json()).toMatchObject({
      error: { code: "PIPELINE_VERSION_CONFIGURATION_INVALID" },
    });
    expect(provider).not.toHaveBeenCalled();
    expect(await (await fetch(path + "/runs")).json()).toEqual([]);
    expect(await (await fetch(path)).json()).toMatchObject({ datasetVersionLockedAt: null });
  });

  it("uses one admission deadline for every pipeline version and persists later unstarted runs", async () => {
    const { scope, version, candidate, path } = await experimentFixture();
    const realNow = performance.now.bind(performance);
    let elapsed = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => realNow() + elapsed);
    const implementation = provider.getMockImplementation();
    if (!implementation) throw new Error("Missing fixture provider.");
    provider.mockImplementationOnce(async (url, options) => {
      const result = await implementation(url, options);
      elapsed = 10 * 60_000;
      return result;
    });
    try {
      const response = await executeExperiment(path, { concurrency: 1 });
      expect(response.status).toBe(200);
      const result = await response.json();
      const first = result.runs.find(
        (item: { pipelineVersionId: string }) => item.pipelineVersionId === version.id,
      );
      const second = result.runs.find(
        (item: { pipelineVersionId: string }) => item.pipelineVersionId === candidate.id,
      );
      expect(first.status).toBe("completed");
      expect(second).toMatchObject({ status: "failed", failureCode: "EVALUATION_BATCH_TIMEOUT" });
      expect(await (await history(scope.projectId, second.runId)).json()).toMatchObject({
        cases: [{ status: "not_run", metrics: null, pipelineRunId: null, telemetry: null }],
        summary: { completedCases: 0, notRunCases: 1 },
      });
      const metrics = await (await experimentMetrics(path, result.experimentExecutionId)).json();
      expect(metrics.runs).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            runId: first.runId,
            summary: expect.objectContaining({ completedCases: 1 }),
          }),
          expect.objectContaining({
            runId: second.runId,
            summary: expect.objectContaining({
              completedCases: 0,
              notRunCases: 1,
              errorRate: { rate: null, attemptedCases: 0, coverage: 0 },
              accuracy: expect.objectContaining({ accuracy: null, coverage: 0 }),
              recall: expect.objectContaining({ recall: null, coverage: 0 }),
              precision: expect.objectContaining({ precision: null, coverage: 0 }),
            }),
          }),
        ]),
      );
      expect(provider).toHaveBeenCalledTimes(1);
    } finally {
      clock.mockRestore();
    }
  });

  it("redacts all affected admitted runs and prevents a later pipeline from starting", async () => {
    const { scope, source, path } = await experimentFixture();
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
    const accepted = executeExperiment(path);
    try {
      await vi.waitFor(() => expect(provider).toHaveBeenCalledTimes(1));
      await deleteDocumentVersion(database.db, directory, {
        ...scope,
        documentId: source.documentId,
        documentVersionId: source.documentVersionId,
      });
    } finally {
      release();
    }
    const response = await accepted;
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.runs).toHaveLength(2);
    for (const run of result.runs) {
      expect(run).toMatchObject({
        status: "failed",
        redactedAt: expect.any(String),
        failureCode: "EVALUATION_SOURCES_UNAVAILABLE",
      });
      expect(await (await history(scope.projectId, run.runId)).json()).toMatchObject({
        summary: null,
        cases: [{ metrics: null, generation: null, telemetry: null }],
      });
    }
    expect(provider).toHaveBeenCalledTimes(1);
  });

  it("expires the entire admitted execution and keeps unstarted case history", async () => {
    const { scope, experiment, version, candidate, path } = await experimentFixture();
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
    const accepted = executeExperiment(path);
    try {
      await vi.waitFor(() => expect(provider).toHaveBeenCalledTimes(1));
      const active = await (await fetch(path + "/runs")).json();
      await database.db
        .update(evaluationRuns)
        .set({ deadlineAt: new Date(0) })
        .where(eq(evaluationRuns.experimentId, experiment.id));
      const expired = await (await experimentMetrics(path, active[0].experimentExecutionId)).json();
      expect(expired.runs).toHaveLength(2);
      for (const run of expired.runs) {
        expect(run).toMatchObject({ status: "failed", failureCode: "EVALUATION_RUN_INTERRUPTED" });
        const detail = await (await history(scope.projectId, run.runId)).json();
        expect(run.summary).toEqual(detail.summary);
        expect(detail.cases).toMatchObject([
          {
            status: run.pipelineVersionId === version.id ? "execution_failed" : "not_run",
            metrics: null,
            telemetry: null,
          },
        ]);
      }
    } finally {
      release();
    }
    const response = await accepted;
    expect(response.status).toBe(200);
    const result = await response.json();
    const unstarted = result.runs.find(
      (run: { pipelineVersionId: string }) => run.pipelineVersionId === candidate.id,
    );
    expect(await (await history(scope.projectId, unstarted.runId)).json()).toMatchObject({
      cases: [{ status: "not_run", pipelineRunId: null, telemetry: null }],
    });
    expect(provider).toHaveBeenCalledTimes(1);
    expect((await (await fetch(path)).json()).datasetVersionLockedAt).toEqual(expect.any(String));
  });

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
          errorRate: { rate: 0, attemptedCases: 1, coverage: 1 / 3 },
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
          errorRate: { rate: 0.5, attemptedCases: 2, coverage: 0.5 },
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
