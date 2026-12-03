import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDatabase } from "./client.ts";

async function runMigrations() {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error("Set DATABASE_URL before running migrations.");
  }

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
