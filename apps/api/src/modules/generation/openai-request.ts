import { setTimeout as delay } from "node:timers/promises";
import OpenAI, { APIError } from "openai";
import { readOpenAiTextTelemetry, type RecordProviderCall } from "../../ai/telemetry.ts";
import { ApiError } from "../../http/errors.ts";

const deadlineMs = 30_000;
const quotaCodes = new Set([
  "insufficient_quota",
  "credit_balance_exhausted",
  "billing_hard_limit_reached",
  "organization_spend_limit_exceeded",
  "project_spend_limit_exceeded",
  "api_key_spend_limit_exceeded",
  "organization_usage_limit_exceeded",
]);

function isQuotaError(error: APIError) {
  return quotaCodes.has(error.code ?? "") || quotaCodes.has(error.type ?? "");
}

function retryDelay(error: unknown) {
  if (!(error instanceof APIError) || isQuotaError(error)) return undefined;
  const throttled =
    error.status === 429 &&
    (error.type === "rate_limit_error" ||
      error.code === "rate_limit_exceeded" ||
      error.code === "slow_down");
  if (error.status !== 503 && !throttled) return undefined;

  const retryAfter = error.headers?.get("retry-after")?.trim();
  if (retryAfter && /^\d+(\.\d+)?$/.test(retryAfter)) return Math.ceil(Number(retryAfter) * 1_000);
  const retryAt = Date.parse(retryAfter ?? "");
  if (Number.isFinite(retryAt)) return Math.max(0, retryAt - Date.now());
  return 250 + Math.floor(Math.random() * 251);
}

function requestError(error: unknown, signal: AbortSignal) {
  const options = { cause: error };
  const status = error instanceof APIError ? error.status : undefined;
  if (
    signal.aborted ||
    error instanceof OpenAI.APIConnectionTimeoutError ||
    status === 408 ||
    status === 504
  ) {
    return new ApiError(504, "GENERATION_TIMEOUT", "The generation request timed out.", options);
  }
  if (error instanceof APIError && isQuotaError(error)) {
    return new ApiError(
      503,
      "GENERATION_QUOTA_EXCEEDED",
      "The generation provider's usage limit was reached.",
      options,
    );
  }
  if (status === 401 || status === 403) {
    return new ApiError(
      503,
      "GENERATION_ACCESS_DENIED",
      "The generation provider denied access.",
      options,
    );
  }
  if (status === 429) {
    return new ApiError(
      503,
      "GENERATION_RATE_LIMITED",
      "The generation provider is rate limited.",
      options,
    );
  }
  if (status === 503) {
    return new ApiError(
      503,
      "GENERATION_UNAVAILABLE",
      "The generation provider is temporarily unavailable.",
      options,
    );
  }
  return new ApiError(
    502,
    "GENERATION_PROVIDER_ERROR",
    "OpenAI generation request failed.",
    options,
  );
}

export async function requestGenerationResponse(
  client: OpenAI,
  request: OpenAI.Responses.ResponseCreateParamsNonStreaming & { model: string },
  recordCall?: RecordProviderCall,
) {
  const deadlineAt = performance.now() + deadlineMs;
  const signal = AbortSignal.timeout(deadlineMs);
  const options = { signal, maxRetries: 0 };

  for (let attempt = 0; ; attempt++) {
    let startedAt: number | undefined;
    try {
      signal.throwIfAborted();
      if (performance.now() >= deadlineAt) throw new OpenAI.APIConnectionTimeoutError();
      startedAt = performance.now();
      const response = await client.responses.create(request, options);
      recordCall?.({
        status: response.status === "completed" ? "completed" : "failed",
        telemetry: readOpenAiTextTelemetry(
          response,
          Math.round(performance.now() - startedAt),
          request.model,
        ),
      });
      return response;
    } catch (error) {
      if (startedAt !== undefined) {
        recordCall?.({
          status: "failed",
          telemetry: { model: request.model, latencyMs: Math.round(performance.now() - startedAt) },
        });
      }
      const waitMs = attempt === 0 && !signal.aborted ? retryDelay(error) : undefined;
      if (waitMs === undefined || performance.now() + waitMs >= deadlineAt) {
        throw requestError(error, signal);
      }
      if (waitMs > 0) {
        await delay(waitMs, undefined, { signal }).catch((error: unknown) => {
          throw requestError(error, signal);
        });
      }
    }
  }
}
