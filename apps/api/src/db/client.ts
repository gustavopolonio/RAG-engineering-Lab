import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema.ts";

export type Database = NodePgDatabase<typeof schema>;
export type QueryDatabase = Pick<Database, "select" | "insert" | "update" | "delete" | "$count">;

export function createDatabase(connectionString: string) {
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 5_000 });
  const db = drizzle({ client: pool, schema });
  return { db, pool };
}
