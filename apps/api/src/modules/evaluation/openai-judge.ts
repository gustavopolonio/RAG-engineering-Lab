import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";
import { ApiError } from "../../http/errors.ts";
import type { RubricGradingRequest } from "./rubric.ts";

const judgeSettings = {
  model: "gpt-6-luna",
  maxOutputTokens: 400,
  reasoningEffort: "none",
} as const;

const verdictSchema = z.strictObject({
  verdict: z.enum(["pass", "fail"]),
  rationale: z.string(),
});
const verdictFormat = zodTextFormat(verdictSchema, "rubric_verdict");

function invalidVerdict() {
  return new ApiError(502, "JUDGE_INVALID_RESPONSE", "OpenAI returned an invalid grading verdict.");
}

function readJudgeVerdict(text: string) {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw invalidVerdict();
  }
  const parsed = verdictSchema.safeParse(value);
  if (!parsed.success) throw invalidVerdict();
  const rationale = parsed.data.rationale.trim();
  if (!rationale || rationale.includes("\u0000") || /[\uD800-\uDFFF]/u.test(rationale)) {
    throw invalidVerdict();
  }
  return { verdict: parsed.data.verdict, rationale };
}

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
          text: { format: verdictFormat },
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
      ...readJudgeVerdict(response.output_text),
      model: response.model,
      prompt: { id: prompt.id, version: prompt.version },
      configuration: judgeSettings,
    };
  };
}
