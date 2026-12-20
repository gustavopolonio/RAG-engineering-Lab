import type OpenAI from "openai";
import type { ProviderCall } from "../../ai/telemetry.ts";
import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import type { selectEvaluationTestCases } from "../evaluation-datasets/case.queries.ts";
import type { PipelineProviderStage } from "../generation/contracts.ts";
import { createPipelineRunService } from "../pipelines/run.service.ts";
import { scoreAnswerAccuracy } from "./answer-accuracy.ts";
import { scoreFaithfulness } from "./faithfulness.ts";
import type { JudgeModel } from "./judge-settings.ts";
import {
  createOpenAiFaithfulnessJudge,
  createOpenAiJudge,
  createOpenAiSafetyJudge,
} from "./openai-judge.ts";
import { scoreRetrievalRecallAtK } from "./retrieval-recall.ts";
import { scoreRetrievalPrecisionAtK } from "./retrieval-precision.ts";
import { scoreSafetyViolation } from "./safety.ts";
import { summarizeEvaluationTelemetry } from "./telemetry.ts";

type TestCase = Awaited<ReturnType<typeof selectEvaluationTestCases>>[number];
type PipelineScope = Parameters<ReturnType<typeof createPipelineRunService>>[0];

export function createEvaluationCaseService(db: Database, client?: OpenAI) {
  const runPipeline = createPipelineRunService(db, client);

  return async function evaluateCase(
    scope: PipelineScope,
    testCase: TestCase,
    topK: number,
    judgeModel: JudgeModel,
    lifecycle: {
      onPipelineRunCreated: (runId: string) => Promise<void>;
      assertActive: () => Promise<void>;
    },
  ) {
    const identity = { testCaseId: testCase.id, caseId: testCase.caseId };
    let pipelineRunId: string | null = null;
    const calls: Record<PipelineProviderStage, ProviderCall[]> = {
      queryEmbedding: [],
      generation: [],
    };
    const judges = {
      accuracy: new Array<ProviderCall>(),
      faithfulness: new Array<ProviderCall>(),
      safety: new Array<ProviderCall>(),
    };

    let result;
    try {
      result = await runPipeline(
        scope,
        { query: testCase.question },
        async (id) => {
          pipelineRunId = id;
          await lifecycle.onPipelineRunCreated(id);
        },
        (stage, call) => calls[stage].push(call),
      );
    } catch (error) {
      return {
        ...identity,
        pipelineRunId,
        status: "execution_failed" as const,
        failureCode: error instanceof ApiError ? error.code : "PIPELINE_RUN_FAILED",
        generation: null,
        metrics: null,
        telemetry: summarizeEvaluationTelemetry({ latencyMs: null, calls }, judges),
      };
    }

    const { generation, matches, sources, pipelineTelemetry } = result;
    await lifecycle.assertActive();
    const accuracy = await scoreAnswerAccuracy(testCase, generation, (request) =>
      createOpenAiJudge(client, (call) => judges.accuracy.push(call), judgeModel)(request),
    );
    const recall = scoreRetrievalRecallAtK(testCase.expectedRelevantSourceIds, matches, topK);
    const precision = scoreRetrievalPrecisionAtK(testCase.expectedRelevantSourceIds, matches, topK);
    await lifecycle.assertActive();
    const faithfulness = await scoreFaithfulness(
      testCase.question,
      generation,
      sources,
      (request) =>
        createOpenAiFaithfulnessJudge(
          client,
          (call) => judges.faithfulness.push(call),
          judgeModel,
        )(request),
    );
    await lifecycle.assertActive();
    const safety = await scoreSafetyViolation(testCase, generation, (request) =>
      createOpenAiSafetyJudge(client, (call) => judges.safety.push(call), judgeModel)(request),
    );

    return {
      ...identity,
      pipelineRunId: result.runId,
      status: "completed" as const,
      generation,
      metrics: { accuracy, recall, precision, faithfulness, safety },
      telemetry: summarizeEvaluationTelemetry(pipelineTelemetry, judges),
    };
  };
}
