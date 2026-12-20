import { DrizzleQueryError } from "drizzle-orm";
import type { ErrorRequestHandler, RequestHandler } from "express";
import { DatabaseError } from "pg";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export const routeNotFound: RequestHandler = (_request, _response, next) => {
  next(new ApiError(404, "NOT_FOUND", "Route not found."));
};

const bodyErrors = new Map([
  [
    "entity.parse.failed",
    { status: 400, code: "INVALID_JSON", message: "Request body contains invalid JSON." },
  ],
  [
    "entity.too.large",
    { status: 413, code: "BODY_TOO_LARGE", message: "Request body is too large." },
  ],
  [
    "charset.unsupported",
    {
      status: 415,
      code: "UNSUPPORTED_CHARSET",
      message: "Request character encoding is unsupported.",
    },
  ],
  [
    "encoding.unsupported",
    {
      status: 415,
      code: "UNSUPPORTED_ENCODING",
      message: "Request content encoding is unsupported.",
    },
  ],
]);

const foreignKeyErrors = new Map([
  [
    "documents_knowledge_base_id_knowledge_bases_id_fk",
    {
      code: "DOCUMENTS_PRESENT",
      message: "This resource contains document records and cannot be deleted yet.",
    },
  ],
  [
    "experiments_dataset_version_fk",
    { code: "EXPERIMENT_DATASET_IN_USE", message: "This dataset is selected by an experiment." },
  ],
]);

export const handleApiError: ErrorRequestHandler = (error: unknown, _request, response, next) => {
  if (response.headersSent) {
    next(new Error("The request failed after the response started."));
    return;
  }

  if (error instanceof Error && "type" in error && typeof error.type === "string") {
    const bodyError = bodyErrors.get(error.type);
    if (bodyError) {
      const { status, code, message } = bodyError;
      response.status(status).json({ error: { code, message } });
      return;
    }
  }

  if (
    error instanceof DrizzleQueryError &&
    error.cause instanceof DatabaseError &&
    error.cause.code === "23503"
  ) {
    const conflict = foreignKeyErrors.get(error.cause.constraint ?? "");
    if (conflict) {
      response.status(409).json({ error: conflict });
      return;
    }
  }

  if (
    error instanceof ApiError &&
    Number.isInteger(error.status) &&
    ((error.status >= 400 && error.status < 500) || [502, 503, 504].includes(error.status))
  ) {
    response.status(error.status).json({ error: { code: error.code, message: error.message } });
    return;
  }

  response.status(500).json({
    error: { code: "INTERNAL_SERVER_ERROR", message: "An unexpected error occurred." },
  });
};
