import type OpenAI from "openai";
import type { Database } from "../../db/client.ts";
import type { RetrievalRequest } from "../retrieval/contracts.ts";
import { createRetriever, requireSearchableIndex } from "../retrieval/service.ts";
import { buildGenerationSources, defaultContextTokenBudget } from "./context.ts";
import type { GenerationResult } from "./contracts.ts";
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
  ) {
    const { indexVersionId, matches } = await retriever.retrieve(request);
    const sources = buildGenerationSources(matches, settings.maxContextTokens);
    const result = {
      indexVersionId,
      prompt: { id: prompt.id, version: prompt.version },
      matches,
      sources,
    };
    if (sources.length === 0) {
      const generation: GenerationResult = {
        status: "insufficient_evidence",
        answer: insufficientEvidenceAnswer,
        citations: [],
      };
      return { ...result, generation };
    }

    const generation = await provider.generate({
      question: request.query,
      instructions: prompt.instructions,
      customInstructions: prompt.customInstructions,
      sources,
      model: settings.model,
      maxOutputTokens: settings.maxOutputTokens,
    });

    // A source may have been deleted while the provider was generating the answer.
    await requireSearchableIndex(db, request.projectId, indexVersionId);
    if (generation.status === "insufficient_evidence" && generation.citations.length === 0) {
      return { ...result, generation: { ...generation, answer: insufficientEvidenceAnswer } };
    }
    return { ...result, generation };
  };
}
