import type OpenAI from "openai";
import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import type { RetrievalRequest } from "../retrieval/contracts.ts";
import { createRetriever, requireSearchableIndex } from "../retrieval/service.ts";
import { buildGenerationSources } from "./context.ts";
import { createOpenAiGenerationProvider } from "./openai-provider.ts";
import { groundedAnswerPrompt } from "./prompts.ts";

const generationSettings = { model: "gpt-6-luna", maxOutputTokens: 400 } as const;

export function createGroundedAnswerService(db: Database, client?: OpenAI) {
  const retriever = createRetriever(db, client);
  const provider = createOpenAiGenerationProvider(client);

  return async function generateGroundedAnswer(request: RetrievalRequest) {
    const { indexVersionId, matches } = await retriever.retrieve(request);
    const sources = buildGenerationSources(matches);
    if (sources.length === 0) {
      throw new ApiError(
        422,
        "GENERATION_CONTEXT_REQUIRED",
        "No retrieved passages fit the generation context.",
      );
    }

    const generation = await provider.generate({
      question: request.query,
      instructions: groundedAnswerPrompt.instructions,
      sources,
      ...generationSettings,
    });

    // A source may have been deleted while the provider was generating the answer.
    await requireSearchableIndex(db, request.projectId, indexVersionId);
    return {
      indexVersionId,
      prompt: { id: groundedAnswerPrompt.id, version: groundedAnswerPrompt.version },
      sources,
      generation,
    };
  };
}
