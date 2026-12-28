export type Project = { id: string; name: string };
export type KnowledgeBase = { id: string; name: string };
export type IngestionRun = {
  status: "processing" | "ready" | "failed";
  stage: "chunking" | "embedding" | "storing" | "complete";
  chunkCount: number | null;
  failureReason: string | null;
};
export type SourceDocument = {
  documentId: string;
  documentVersionId: string;
  filename: string;
  mediaType: string;
  version: number;
  sizeBytes: number;
  createdAt: string;
  deletedAt: string | null;
  latestRun: (IngestionRun & { deadlineAt: string }) | null;
};

export const projectsPath = "/api/projects";

export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly headers: Headers,
  ) {
    super(message);
  }
}

async function fetchResponse(path: string, options?: RequestInit) {
  let response: Response;
  try {
    response = await fetch(path, { cache: "no-store", ...options });
  } catch (error) {
    if (options?.signal?.aborted) throw error;
    throw new Error("Could not reach the local API. Try again once it is running.", {
      cause: error,
    });
  }
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => undefined);
    const error = (payload as { error?: { message?: unknown } } | undefined)?.error?.message;
    throw new ApiRequestError(
      typeof error === "string" ? error : "The local API could not complete the request.",
      response.headers,
    );
  }
  return response;
}

export async function request<T>(path: string, options?: RequestInit): Promise<T>;
export async function request(path: string, options?: RequestInit): Promise<unknown> {
  const response = await fetchResponse(path, options);
  if (response.status === 204) return undefined;
  const payload: unknown = await response.json().catch(() => undefined);
  if (payload === undefined) {
    throw new ApiRequestError("The local API could not complete the request.", response.headers);
  }
  return payload;
}

export async function requestFile(path: string) {
  const response = await fetchResponse(path);
  return response.blob();
}

export function jsonRequest(method: "POST" | "PATCH" | "PUT", body: object): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}
