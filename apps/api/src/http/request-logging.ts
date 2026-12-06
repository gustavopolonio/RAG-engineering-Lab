import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import type { RequestHandler } from "express";
import { logger } from "../logger.ts";

export const logRequest: RequestHandler = (request, response, next) => {
  const requestId = randomUUID();
  const startedAt = performance.now();
  response.setHeader("X-Request-Id", requestId);

  response.once("close", () => {
    const routePath: unknown = request.route?.path;
    const contentType = response.getHeader("Content-Type");
    const eventStream =
      typeof contentType === "string" && contentType.startsWith("text/event-stream");
    const finished = response.writableFinished || (response.headersSent && eventStream);
    const fields = {
      requestId,
      method: request.method,
      path: typeof routePath === "string" ? routePath : "<unmatched>",
      status: response.headersSent ? response.statusCode : null,
      durationMs: Math.round(performance.now() - startedAt),
    };
    if (!finished || response.statusCode >= 500) {
      logger.error(fields, finished ? "HTTP request failed." : "HTTP request interrupted.");
    } else {
      logger.info(fields, "HTTP request completed.");
    }
  });

  next();
};
