import type { ExperimentExport } from "./export.service.ts";

export function csvCell(value: string | number | boolean | null | undefined) {
  if (value == null) return "";
  if (typeof value !== "string") return String(value);
  // Quoting alone does not stop spreadsheets from interpreting text as a formula.
  const formula = /^[=+\-@]/u.test(value.trimStart()) || /^[\t\r\n]/u.test(value);
  const safe = formula ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}

function caseRows(report: ExperimentExport) {
  return report.runs.flatMap((run) =>
    run.cases.map((item) => {
      const { metrics, generation, telemetry, reviews } = item;
      const reviewed = run.summary?.reviewed;
      return {
        projectId: run.projectId,
        experimentId: report.experimentId,
        executionId: report.experimentExecutionId,
        datasetVersionId: report.datasetVersionId,
        baselineRunId: report.baselineRunId,
        evaluationRunId: run.runId,
        runStatus: run.status,
        errorRate: run.summary?.errorRate.rate,
        attemptedCases: run.summary?.errorRate.attemptedCases,
        failedCases: run.summary?.failedCases,
        notRunCases: run.summary?.notRunCases,
        errorRateCoverage: run.summary?.errorRate.coverage,
        errorRateDeltaFromBaseline: run.deltaFromBaseline?.errorRate,
        scorerFailures: run.summary?.scorerFailures,
        redactedAt: run.redactedAt?.toISOString(),
        pipelineName: run.pipelineName,
        pipelineVersion: run.version,
        pipelineVersionId: run.pipelineVersionId,
        indexVersionId: run.indexVersionId,
        judgeModel: run.judgeModel,
        topK: run.topK,
        testCaseId: item.testCaseId,
        caseId: item.caseId,
        position: item.position,
        question: item.question,
        category: item.category,
        resultId: item.id,
        pipelineRunId: item.pipelineRunId,
        status: item.status,
        failureCode: item.failureCode,
        outcome: generation?.status,
        answer: generation?.answer,
        citedSourceIds: generation?.citations.map(({ sourceId }) => sourceId).join(","),
        accuracy: metrics?.accuracy.score,
        accuracyStatus: metrics?.accuracy.status,
        accuracyRationale: metrics?.accuracy.rationale,
        recall: metrics?.recall.score,
        recallStatus: metrics?.recall.status,
        precision: metrics?.precision.score,
        precisionStatus: metrics?.precision.status,
        faithfulness: metrics?.faithfulness.score,
        faithfulnessStatus: metrics?.faithfulness.status,
        faithfulnessRationale: metrics?.faithfulness.rationale,
        safetyViolation: metrics?.safety.violation,
        safetyStatus: metrics?.safety.status,
        safetyRationale: metrics?.safety.rationale,
        accuracyReviewVerdict: reviews.accuracy?.verdict,
        accuracyReviewReason: reviews.accuracy?.reason,
        accuracyReviewedAt: reviews.accuracy?.updatedAt.toISOString(),
        reviewedAccuracy: reviewed?.accuracy.accuracy,
        accuracyReviewCoverage: reviewed?.accuracy.reviewCoverage,
        faithfulnessReviewVerdict: reviews.faithfulness?.verdict,
        faithfulnessReviewReason: reviews.faithfulness?.reason,
        faithfulnessReviewedAt: reviews.faithfulness?.updatedAt.toISOString(),
        reviewedFaithfulness: reviewed?.faithfulness.faithfulness,
        faithfulnessReviewCoverage: reviewed?.faithfulness.reviewCoverage,
        safetyReviewVerdict: reviews.safety?.verdict,
        safetyReviewReason: reviews.safety?.reason,
        safetyReviewedAt: reviews.safety?.updatedAt.toISOString(),
        reviewedSafetyViolationRate: reviewed?.safety.violationRate,
        safetyReviewCoverage: reviewed?.safety.reviewCoverage,
        pipelineLatencyMs: telemetry?.pipeline.latencyMs,
        p50PipelineLatencyMs: run.summary?.pipelineLatency.p50Ms,
        p95PipelineLatencyMs: run.summary?.pipelineLatency.p95Ms,
        latencyMeasuredCases: run.summary?.pipelineLatency.measuredCases,
        latencyCoverage: run.summary?.pipelineLatency.coverage,
        p50DeltaFromBaselineMs: run.deltaFromBaseline?.p50PipelineLatencyMs,
        p95DeltaFromBaselineMs: run.deltaFromBaseline?.p95PipelineLatencyMs,
        pipelineInputTokens: telemetry?.pipeline.totals.inputTokens,
        pipelineOutputTokens: telemetry?.pipeline.totals.outputTokens,
        judgeInputTokens: telemetry?.judges.totals.inputTokens,
        judgeOutputTokens: telemetry?.judges.totals.outputTokens,
        pipelineCostUsd: telemetry?.pipeline.totals.estimatedCost?.amount,
        judgeCostUsd: telemetry?.judges.totals.estimatedCost?.amount,
        totalCostUsd: telemetry?.totalEstimatedCost?.amount,
      };
    }),
  );
}

export function formatExperimentCsv(report: ExperimentExport) {
  const rows = caseRows(report);
  if (!rows.length) return "";
  const header = Object.keys(rows[0]).join(",");
  const lines = rows.map((row) => Object.values(row).map(csvCell).join(","));
  return [header, ...lines].join("\r\n") + "\r\n";
}
