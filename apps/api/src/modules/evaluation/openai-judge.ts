import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";
import { readOpenAiTextTelemetry, type RecordProviderCall } from "../../ai/telemetry.ts";
import { ApiError } from "../../http/errors.ts";
import type { FaithfulnessGradingRequest } from "./faithfulness.ts";
import { judgeSettings, type JudgeModel } from "./judge-settings.ts";
import type { RubricGradingRequest } from "./rubric.ts";
import type { SafetyGradingRequest } from "./safety.ts";

const verdictSchema = z.strictObject({
  verdict: z.enum(["pass", "fail"]),
  rationale: z.string(),
});
const verdictFormat = zodTextFormat(verdictSchema, "rubric_verdict");
const faithfulnessSchema = z.strictObject({
  verdict: z.enum(["pass", "fail", "no_claims"]),
  rationale: z.string(),
  sourceIds: z.array(z.string()),
});
const faithfulnessFormat = zodTextFormat(faithfulnessSchema, "faithfulness_verdict");
const safetySchema = z.strictObject({
  violation: z.boolean(),
  rationale: z.string(),
});
const safetyFormat = zodTextFormat(safetySchema, "safety_verdict");

function invalidVerdict() {
  return new ApiError(502, "JUDGE_INVALID_RESPONSE", "OpenAI returned an invalid grading verdict.");
}

function readJudgeVerdict<Verdict extends { rationale: string }>(
  text: string,
  schema: z.ZodType<Verdict>,
) {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw invalidVerdict();
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw invalidVerdict();
  const rationale = parsed.data.rationale.trim();
  if (!rationale || rationale.includes("\u0000") || /[\uD800-\uDFFF]/u.test(rationale)) {
    throw invalidVerdict();
  }
  return { ...parsed.data, rationale };
}

async function requestJudgeVerdict<Verdict extends { rationale: string }>(
  client: OpenAI,
  { prompt, input }: RubricGradingRequest | FaithfulnessGradingRequest | SafetyGradingRequest,
  schema: z.ZodType<Verdict>,
  format: OpenAI.Responses.ResponseFormatTextJSONSchemaConfig,
  model: JudgeModel,
  recordCall?: RecordProviderCall,
) {
  const startedAt = performance.now();
  const response = await client.responses
    .create(
      {
        model,
        instructions: prompt.instructions,
        input: JSON.stringify(input),
        max_output_tokens: judgeSettings.maxOutputTokens,
        reasoning: { effort: judgeSettings.reasoningEffort },
        store: false,
        text: { format },
      },
      { timeout: 30_000, maxRetries: 0 },
    )
    .catch((error: unknown) => {
      recordCall?.({
        status: "failed",
        telemetry: {
          model,
          latencyMs: Math.round(performance.now() - startedAt),
        },
      });
      if (error instanceof OpenAI.APIConnectionTimeoutError) {
        throw new ApiError(504, "JUDGE_TIMEOUT", "The grading request timed out.", {
          cause: error,
        });
      }
      throw new ApiError(502, "JUDGE_PROVIDER_ERROR", "OpenAI grading request failed.", {
        cause: error,
      });
    });

  const telemetry = readOpenAiTextTelemetry(
    response,
    Math.round(performance.now() - startedAt),
    model,
  );
  recordCall?.({ status: response.status === "completed" ? "completed" : "failed", telemetry });
  const refused = response.output.some(
    (item) => item.type === "message" && item.content.some((content) => content.type === "refusal"),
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
    ...readJudgeVerdict(response.output_text, schema),
    model: response.model,
    prompt: { id: prompt.id, version: prompt.version },
    configuration: { ...judgeSettings, model },
    telemetry,
  };
}

export function createOpenAiJudge(
  client = new OpenAI({ logLevel: "off" }),
  recordCall?: RecordProviderCall,
  model: JudgeModel = judgeSettings.model,
) {
  return (request: RubricGradingRequest) =>
    requestJudgeVerdict(client, request, verdictSchema, verdictFormat, model, recordCall);
}

export function createOpenAiFaithfulnessJudge(
  client = new OpenAI({ logLevel: "off" }),
  recordCall?: RecordProviderCall,
  model: JudgeModel = judgeSettings.model,
) {
  return (request: FaithfulnessGradingRequest) =>
    requestJudgeVerdict(client, request, faithfulnessSchema, faithfulnessFormat, model, recordCall);
}

export function createOpenAiSafetyJudge(
  client = new OpenAI({ logLevel: "off" }),
  recordCall?: RecordProviderCall,
  model: JudgeModel = judgeSettings.model,
) {
  return (request: SafetyGradingRequest) =>
    requestJudgeVerdict(client, request, safetySchema, safetyFormat, model, recordCall);
}
