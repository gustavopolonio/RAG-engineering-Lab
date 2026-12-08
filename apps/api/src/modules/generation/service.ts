import type OpenAI from "openai";
import type { Database } from "../../db/client.ts";
import type { RetrievalRequest } from "../retrieval/contracts.ts";
import { createRetriever, requireSearchableIndex } from "../retrieval/service.ts";
import { buildGenerationSources } from "./context.ts";
import type { GenerationResult } from "./contracts.ts";
import { createOpenAiGenerationProvider } from "./openai-provider.ts";
import { groundedAnswerPrompt } from "./prompts.ts";

export const generationSettings = { model: "gpt-6-luna", maxOutputTokens: 400 } as const;
const insufficientEvidenceAnswer =
  "The retrieved sources do not provide enough evidence to answer this question.";

export function createGroundedAnswerService(db: Database, client?: OpenAI) {
  const retriever = createRetriever(db, client);
  const provider = createOpenAiGenerationProvider(client);

  return async function generateGroundedAnswer(request: RetrievalRequest) {
    const { indexVersionId, matches } = await retriever.retrieve(request);
    const sources = buildGenerationSources(matches);
    const result = {
      indexVersionId,
      prompt: { id: groundedAnswerPrompt.id, version: groundedAnswerPrompt.version },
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
      instructions: groundedAnswerPrompt.instructions,
      sources,
      ...generationSettings,
    });

    // A source may have been deleted while the provider was generating the answer.
    await requireSearchableIndex(db, request.projectId, indexVersionId);
    if (generation.status === "insufficient_evidence" && generation.citations.length === 0) {
      return { ...result, generation: { ...generation, answer: insufficientEvidenceAnswer } };
    }
    return { ...result, generation };
  };
}
