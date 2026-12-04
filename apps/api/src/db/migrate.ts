import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { readDatabaseEnvironment } from "../env.ts";
import { createDatabase } from "./client.ts";

async function runMigrations() {
  const { DATABASE_URL: connectionString } = readDatabaseEnvironment();

  const { db, pool } = createDatabase(connectionString);
  try {
    const migrationsFolder = fileURLToPath(new URL("../../drizzle/", import.meta.url));
    await migrate(db, { migrationsFolder });
    console.log("Database migrations are up to date.");
  } catch (error) {
    throw new Error("Database migration failed. Check DATABASE_URL and the migration files.", {
      cause: error,
    });
  } finally {
    await pool.end();
  }
}

try {
  await runMigrations();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
