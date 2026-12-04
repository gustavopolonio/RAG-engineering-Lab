import { describe, expect, it } from "vitest";
import { readApiEnvironment, readDatabaseEnvironment } from "../src/env.ts";

const DATABASE_URL = "postgresql://localhost:5435/rag_lab";

describe("API environment", () => {
  it("applies defaults for unset values", () => {
    expect(readApiEnvironment({ DATABASE_URL })).toEqual({
      DATABASE_URL,
      PORT: 3001,
      LOG_LEVEL: "info",
    });
  });

  it.each(["0", "65535"])("accepts port %s", (PORT) => {
    expect(readApiEnvironment({ DATABASE_URL, PORT }).PORT).toBe(Number(PORT));
  });

  it.each(["", "-1", "65536", "1.5", "1e3"])("rejects invalid port %j", (PORT) => {
    expect(() => readApiEnvironment({ DATABASE_URL, PORT })).toThrow(
      "PORT must be an integer between 0 and 65535.",
    );
  });

  it("validates the log level", () => {
    expect(readApiEnvironment({ DATABASE_URL, LOG_LEVEL: "warn" }).LOG_LEVEL).toBe("warn");
    expect(() => readApiEnvironment({ DATABASE_URL, LOG_LEVEL: "verbose" })).toThrow("LOG_LEVEL");
  });

  it("accepts an absolute document storage directory", () => {
    const DOCUMENT_STORAGE_DIR = "/var/tmp/rag-lab-documents";
    expect(readApiEnvironment({ DATABASE_URL, DOCUMENT_STORAGE_DIR }).DOCUMENT_STORAGE_DIR).toBe(
      DOCUMENT_STORAGE_DIR,
    );
    expect(() => readApiEnvironment({ DATABASE_URL, DOCUMENT_STORAGE_DIR: "relative" })).toThrow(
      "DOCUMENT_STORAGE_DIR must be an absolute path.",
    );
  });
});

describe("database environment", () => {
  it("requires a PostgreSQL URL and omits invalid values from the error", () => {
    const message = /^DATABASE_URL must be a valid PostgreSQL connection URL\.$/;
    expect(() => readDatabaseEnvironment({})).toThrow(message);
    expect(() =>
      readDatabaseEnvironment({ DATABASE_URL: "https://user:fixture-secret@localhost/rag_lab" }),
    ).toThrow(message);
  });

  it("validates database settings independently of API settings", () => {
    expect(
      readDatabaseEnvironment({ DATABASE_URL, PORT: "invalid", LOG_LEVEL: "invalid" }),
    ).toEqual({
      DATABASE_URL,
    });
  });
});
