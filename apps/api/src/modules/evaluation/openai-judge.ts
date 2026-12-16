import OpenAI from "openai";
import { ApiError } from "../../http/errors.ts";
import type { RubricGradingRequest } from "./rubric.ts";

const judgeSettings = {
  model: "gpt-6-luna",
  maxOutputTokens: 400,
  reasoningEffort: "none",
} as const;

export function createOpenAiJudge(client = new OpenAI({ logLevel: "off" })) {
  return async function grade({ prompt, input }: RubricGradingRequest) {
    const response = await client.responses
      .create(
        {
          model: judgeSettings.model,
          instructions: prompt.instructions,
          input: JSON.stringify(input),
          max_output_tokens: judgeSettings.maxOutputTokens,
          reasoning: { effort: judgeSettings.reasoningEffort },
          store: false,
        },
        { timeout: 30_000, maxRetries: 0 },
      )
      .catch((error: unknown) => {
        if (error instanceof OpenAI.APIConnectionTimeoutError) {
          throw new ApiError(504, "JUDGE_TIMEOUT", "The grading request timed out.", {
            cause: error,
          });
        }
        throw new ApiError(502, "JUDGE_PROVIDER_ERROR", "OpenAI grading request failed.", {
          cause: error,
        });
      });

    const refused = response.output.some(
      (item) =>
        item.type === "message" && item.content.some((content) => content.type === "refusal"),
    );
    if (refused) {
      throw new ApiError(422, "JUDGE_REFUSED", "OpenAI refused to grade the answer.");
    }
    if (
      response.status !== "completed" ||
      typeof response.output_text !== "string" ||
      !response.output_text.trim() ||
      typeof response.model !== "string" ||
      !response.model.trim()
    ) {
      throw new ApiError(502, "JUDGE_INVALID_RESPONSE", "OpenAI returned an incomplete grade.");
    }

    return {
      outputText: response.output_text,
      model: response.model,
      prompt: { id: prompt.id, version: prompt.version },
      configuration: judgeSettings,
    };
  };
}
