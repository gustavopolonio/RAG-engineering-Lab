import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type OpenAI from "openai";
import { createApp } from "../src/app.ts";
import { createDatabase } from "../src/db/client.ts";
import { logger } from "../src/logger.ts";
import { startHttpTestServer } from "./http-server.ts";

export async function startDatabaseTestServer(
  documentStorageDirectory?: string,
  retrievalClient?: OpenAI,
) {
  const testUrl = process.env.TEST_DATABASE_URL;
  if (!testUrl) throw new Error("Set TEST_DATABASE_URL to a dedicated PostgreSQL test database.");

  const schema = `api_test_${randomUUID().replaceAll("-", "")}`;
  const schemaUrl = new URL(testUrl);
  schemaUrl.searchParams.set("options", `-c search_path=${schema},public`);
  const admin = createDatabase(testUrl);
  const database = createDatabase(schemaUrl.href);
  const originalLogLevel = logger.level;
  let server: Awaited<ReturnType<typeof startHttpTestServer>> | undefined;
  let schemaCreated = false;

  async function close() {
    try {
      await server?.close();
      await database.pool.end();
      if (schemaCreated) {
        await admin.db.execute(sql`DROP SCHEMA ${sql.identifier(schema)} CASCADE`);
      }
    } finally {
      logger.level = originalLogLevel;
      await admin.pool.end();
    }
  }

  try {
    logger.level = "silent";
    await admin.db.execute(sql`CREATE SCHEMA ${sql.identifier(schema)}`);
    schemaCreated = true;
    await migrate(database.db, {
      migrationsFolder: fileURLToPath(new URL("../drizzle/", import.meta.url)),
      migrationsSchema: schema,
    });
    server = await startHttpTestServer(
      createApp(database.db, documentStorageDirectory, retrievalClient),
    );
    return { db: database.db, baseUrl: server.baseUrl, close };
  } catch (error) {
    await close();
    throw error;
  }
}
