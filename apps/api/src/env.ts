import { isAbsolute } from "node:path";
import { z } from "zod";

const databaseUrlError = "DATABASE_URL must be a valid PostgreSQL connection URL.";
const portError = "PORT must be an integer between 0 and 65535.";

const databaseEnvironment = z.object({
  DATABASE_URL: z
    .string({ error: databaseUrlError })
    .trim()
    .regex(/^postgres(?:ql)?:\/\/\S+$/i, databaseUrlError)
    .pipe(z.url({ protocol: /^postgres(?:ql)?$/i, error: databaseUrlError })),
});

const apiEnvironment = databaseEnvironment.extend({
  DOCUMENT_STORAGE_DIR: z
    .string()
    .trim()
    .refine(isAbsolute, "DOCUMENT_STORAGE_DIR must be an absolute path.")
    .optional(),
  PORT: z
    .string({ error: portError })
    .trim()
    .regex(/^\d+$/, portError)
    .transform(Number)
    .pipe(z.number({ error: portError }).int(portError).min(0, portError).max(65535, portError))
    .default(3001),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"], {
      error: "LOG_LEVEL must be one of fatal, error, warn, info, debug, trace, or silent.",
    })
    .default("info"),
});

export class EnvironmentValidationError extends Error {
  override name = "EnvironmentValidationError";
}

function parseEnvironment<T>(schema: z.ZodType<T>, env: NodeJS.ProcessEnv): T {
  const result = schema.safeParse(env);
  if (!result.success) {
    const messages = new Set(result.error.issues.map(({ message }) => message));
    throw new EnvironmentValidationError([...messages].join(" "));
  }
  return result.data;
}

export function readApiEnvironment(env = process.env) {
  return parseEnvironment(apiEnvironment, env);
}

export function readDatabaseEnvironment(env = process.env) {
  return parseEnvironment(databaseEnvironment, env);
}
