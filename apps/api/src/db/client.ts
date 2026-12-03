import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { projects } from "./schema.ts";

export function createDatabase(connectionString: string) {
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 5_000 });
  const db = drizzle({ client: pool, schema: { projects } });
  return { db, pool };
}
