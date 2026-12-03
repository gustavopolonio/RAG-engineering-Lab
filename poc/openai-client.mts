import OpenAI from "openai";

export function createOpenAIClient(): OpenAI {
  return new OpenAI({ logLevel: "off", timeout: 30_000 });
}

export async function requestOpenAI<T>(operation: "embedding" | "generation", request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (error) {
    const status = error instanceof OpenAI.APIError ? error.status : undefined;
    if (
      operation === "generation" &&
      error instanceof OpenAI.APIError &&
      status === 401 &&
      error.message.includes("api.responses.write")
    ) {
      throw new Error("The OpenAI API key needs Responses Write permission (api.responses.write).", { cause: error });
    }
    const detail = status === undefined ? "Check connectivity and try again." : `HTTP ${status}.`;
    throw new Error(`OpenAI ${operation} request failed. ${detail}`, { cause: error });
  }
}
