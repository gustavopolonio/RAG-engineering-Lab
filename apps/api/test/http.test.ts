import { drizzle } from "drizzle-orm/node-postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { projects } from "../src/db/schema.ts";
import { logger } from "../src/logger.ts";
import { startHttpTestServer } from "./http-server.ts";

describe("API HTTP responses", () => {
  let server: Awaited<ReturnType<typeof startHttpTestServer>>;
  const originalLogLevel = logger.level;

  beforeAll(async () => {
    logger.level = "silent";
    server = await startHttpTestServer(createApp(drizzle.mock({ schema: { projects } })));
  });

  afterAll(async () => {
    logger.level = originalLogLevel;
    await server?.close();
  });

  it("returns liveness and a server-generated request ID", async () => {
    const response = await fetch(`${server.baseUrl}/health`, {
      headers: { "X-Request-Id": "client-supplied-id" },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("X-Request-Id")).toMatch(/^[0-9a-f-]{36}$/i);
    expect(await response.json()).toEqual({ status: "ok" });
  });

  it("returns the central JSON error for a missing route", async () => {
    const response = await fetch(`${server.baseUrl}/missing`);

    expect(response.status).toBe(404);
    expect(response.headers.get("X-Request-Id")).toMatch(/^[0-9a-f-]{36}$/i);
    expect(await response.json()).toEqual({
      error: { code: "NOT_FOUND", message: "Route not found." },
    });
  });
});
