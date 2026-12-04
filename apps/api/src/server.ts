import { app } from "./app.ts";
import { EnvironmentValidationError, readApiEnvironment } from "./env.ts";
import { logger } from "./logger.ts";

try {
  const { PORT: port, LOG_LEVEL: logLevel } = readApiEnvironment();
  logger.level = logLevel;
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
} catch (error) {
  const reason = error instanceof EnvironmentValidationError ? error.message : undefined;
  logger.error({ reason }, "Could not start the API.");
  process.exitCode = 1;
}
