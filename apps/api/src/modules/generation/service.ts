import type OpenAI from "openai";
import type { ProviderCall } from "../../ai/telemetry.ts";
import type { Database } from "../../db/client.ts";
import type { RetrievalRequest } from "../retrieval/contracts.ts";
import { createRetriever, requireSearchableIndex } from "../retrieval/service.ts";
import { buildGenerationSources, defaultContextTokenBudget } from "./context.ts";
import type {
  AnswerStageEvent,
  GenerationResult,
  PipelineProviderStage,
  PipelineTelemetry,
} from "./contracts.ts";
import { createOpenAiGenerationProvider } from "./openai-provider.ts";
import { groundedAnswerPrompt } from "./prompts.ts";
import { generationSettings } from "./settings.ts";

const insufficientEvidenceAnswer =
  "The retrieved sources do not provide enough evidence to answer this question.";

type GroundedAnswerConfiguration = {
  generation: { model: string; maxOutputTokens: number; maxContextTokens: number };
  prompt: { id: string; version: number; instructions: string; customInstructions?: string };
};

const defaultConfiguration = {
  generation: { ...generationSettings, maxContextTokens: defaultContextTokenBudget },
  prompt: groundedAnswerPrompt,
};

export function createGroundedAnswerService(db: Database, client?: OpenAI) {
  const retriever = createRetriever(db, client);
  const provider = createOpenAiGenerationProvider(client);

  return async function generateGroundedAnswer(
    request: RetrievalRequest,
    { generation: settings, prompt }: GroundedAnswerConfiguration = defaultConfiguration,
    recordStage?: (event: AnswerStageEvent) => Promise<void>,
    recordProviderCall?: (stage: PipelineProviderStage, call: ProviderCall) => void,
  ) {
    const startedAt = performance.now();
    const calls: Record<PipelineProviderStage, ProviderCall[]> = {
      queryEmbedding: [],
      generation: [],
    };
    function record(stage: PipelineProviderStage, call: ProviderCall) {
      calls[stage].push(call);
      recordProviderCall?.(stage, call);
    }
    function pipelineTelemetry(): PipelineTelemetry {
      return { latencyMs: Math.round(performance.now() - startedAt), calls };
    }
    await recordStage?.({ stage: "retrieval", status: "running" });
    const { indexVersionId, matches } = await retriever.retrieve(request, (call) =>
      record("queryEmbedding", call),
    );
    await recordStage?.({
      stage: "retrieval",
      status: "completed",
      details: {
        matches: matches.map(({ chunkId, documentVersionId, similarity }) => ({
          chunkId,
          documentVersionId,
          similarity,
        })),
      },
    });
    await recordStage?.({ stage: "context", status: "running" });
    const sources = buildGenerationSources(matches, settings.maxContextTokens);
    await recordStage?.({ stage: "context", status: "completed", details: { sources } });
    const result = {
      indexVersionId,
      prompt: { id: prompt.id, version: prompt.version },
      matches,
      sources,
    };
    if (sources.length === 0) {
      await recordStage?.({ stage: "generation", status: "skipped", reasonCode: "EMPTY_CONTEXT" });
      const generation: GenerationResult = {
        status: "insufficient_evidence",
        answer: insufficientEvidenceAnswer,
        citations: [],
      };
      return { ...result, generation, pipelineTelemetry: pipelineTelemetry() };
    }

    await recordStage?.({ stage: "generation", status: "running" });
    const response = await provider.generate(
      {
        question: request.query,
        instructions: prompt.instructions,
        customInstructions: prompt.customInstructions,
        sources,
        model: settings.model,
        maxOutputTokens: settings.maxOutputTokens,
      },
      (call) => record("generation", call),
    );

    // A source may have been deleted while the provider was generating the answer.
    await requireSearchableIndex(db, request.projectId, indexVersionId);
    const generation =
      response.status === "insufficient_evidence" && response.citations.length === 0
        ? { ...response, answer: insufficientEvidenceAnswer }
        : response;
    await recordStage?.({ stage: "generation", status: "completed", details: { generation } });
    return { ...result, generation, pipelineTelemetry: pipelineTelemetry() };
  };
}
