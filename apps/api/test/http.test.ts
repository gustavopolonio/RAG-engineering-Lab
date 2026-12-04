import { once } from "node:events";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../src/app.ts";
import { logger } from "../src/logger.ts";

describe("API HTTP responses", () => {
  let server: Server | undefined;
  let baseUrl: string;
  const originalLogLevel = logger.level;

  beforeAll(async () => {
    logger.level = "silent";
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Could not determine the test server port.");
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    logger.level = originalLogLevel;
    const listeningServer = server;
    if (listeningServer?.listening) {
      await new Promise<void>((resolve, reject) => {
        listeningServer.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });

  it("returns liveness and a server-generated request ID", async () => {
    const response = await fetch(`${baseUrl}/health`, {
      headers: { "X-Request-Id": "client-supplied-id" },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("X-Request-Id")).toMatch(/^[0-9a-f-]{36}$/i);
    expect(await response.json()).toEqual({ status: "ok" });
  });

  it("returns the central JSON error for a missing route", async () => {
    const response = await fetch(`${baseUrl}/missing`);

    expect(response.status).toBe(404);
    expect(response.headers.get("X-Request-Id")).toMatch(/^[0-9a-f-]{36}$/i);
    expect(await response.json()).toEqual({
      error: { code: "NOT_FOUND", message: "Route not found." },
    });
  });
});
