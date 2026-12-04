import { createApp } from "./app.ts";
import { createDatabase } from "./db/client.ts";
import { EnvironmentValidationError, readApiEnvironment } from "./env.ts";
import { logger } from "./logger.ts";

try {
  const {
    PORT: port,
    LOG_LEVEL: logLevel,
    DATABASE_URL: databaseUrl,
    DOCUMENT_STORAGE_DIR: documentStorageDirectory,
  } = readApiEnvironment();
  logger.level = logLevel;
  const { db, pool } = createDatabase(databaseUrl);
  pool.on("error", () => logger.error("An idle database connection failed."));
  const app = createApp(db, documentStorageDirectory);
  const host = "127.0.0.1";
  const server = app.listen(port, host, (error) => {
    if (error) {
      logger.error({ host, port }, "Could not start the API.");
      process.exitCode = 1;
      return;
    }
    const address = server.address();
    if (address && typeof address !== "string") {
      logger.info({ host, port: address.port }, "API listening.");
    }
  });
  server.once("close", () => {
    void pool.end().catch(() => logger.error("Could not close the database pool."));
  });
} catch (error) {
  const reason = error instanceof EnvironmentValidationError ? error.message : undefined;
  logger.error({ reason }, "Could not start the API.");
  process.exitCode = 1;
}
