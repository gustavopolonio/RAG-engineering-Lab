import { Client, DatabaseError } from "pg";

export async function withDatabase<T>(databaseUrl: string, action: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 5_000,
  });

  try {
    await client.connect().catch((error: unknown) => {
      throw new Error("Could not connect to PostgreSQL. Check DATABASE_URL and that the database is running.", {
        cause: error,
      });
    });
    return await action(client);
  } catch (error) {
    if (error instanceof DatabaseError) {
      const detail = error.code === "42P01"
        ? "Apply the Phase 0 database migration first."
        : `SQLSTATE ${error.code}.`;
      throw new Error(`PostgreSQL query failed. ${detail}`, { cause: error });
    }
    throw error;
  } finally {
    await client.end();
  }
}
