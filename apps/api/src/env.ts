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
  PORT: z
    .string({ error: portError })
    .trim()
    .regex(/^\d+$/, portError)
    .transform(Number)
    .pipe(z.number({ error: portError }).int(portError).min(0, portError).max(65535, portError))
    .default(3001),
});

function parseEnvironment<T>(schema: z.ZodType<T>, env: NodeJS.ProcessEnv): T {
  const result = schema.safeParse(env);
  if (!result.success) {
    const messages = new Set(result.error.issues.map(({ message }) => message));
    throw new Error([...messages].join(" "));
  }
  return result.data;
}

export function readApiEnvironment(env = process.env) {
  return parseEnvironment(apiEnvironment, env);
}

export function readDatabaseEnvironment(env = process.env) {
  return parseEnvironment(databaseEnvironment, env);
}
