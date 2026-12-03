import { createHash } from "node:crypto";
import { Client, DatabaseError } from "pg";
import { defaultChunkOptions, type DocumentChunk } from "./chunk-document.mts";
import { embedChunks, embeddingSettings } from "./embed-chunks.mts";

export async function storeEmbeddings(chunks: readonly DocumentChunk[], databaseUrl: string) {
  if (chunks.length === 0) {
    throw new Error("Provide at least one chunk to store.");
  }
  const chunkPositions = new Set(chunks.map(({ filename, startOffset }) => JSON.stringify([filename, startOffset])));
  if (chunkPositions.size !== chunks.length) {
    throw new Error("Each chunk must have a unique source filename and start offset.");
  }

  const indexId = createHash("sha256")
    .update(JSON.stringify({ chunking: defaultChunkOptions, embedding: embeddingSettings, chunks }))
    .digest("hex");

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

    const existing = await client.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM poc_chunk_embeddings WHERE index_id = $1",
      [indexId],
    );
    const storedCount = existing.rows[0].count;

    if (storedCount === chunks.length) {
      return { indexId, inserted: 0, reused: storedCount, inputTokens: 0 };
    }
    if (storedCount !== 0) {
      throw new Error("The stored index has an unexpected chunk count.");
    }
    if (!process.env.OPENAI_API_KEY?.trim()) {
      throw new Error("Set OPENAI_API_KEY to generate embeddings for this index.");
    }

    const batch = await embedChunks(chunks);
    const rows = batch.chunks.map(({ filename, startOffset, endOffset, content, embedding }) => ({
      filename,
      start_offset: startOffset,
      end_offset: endOffset,
      content,
      embedding: JSON.stringify(embedding),
    }));

    const { rowCount } = await client.query(
      `INSERT INTO poc_chunk_embeddings (index_id, filename, start_offset, end_offset, content, model, embedding)
       SELECT $1, filename, start_offset, end_offset, content, $2, embedding::vector
       FROM jsonb_to_recordset($3::jsonb) AS chunk(
         filename text, start_offset integer, end_offset integer, content text, embedding text
       )
       ON CONFLICT (index_id, filename, start_offset) DO NOTHING`,
      [indexId, batch.model, JSON.stringify(rows)],
    );

    const inserted = rowCount ?? 0;
    return { indexId, inserted, reused: chunks.length - inserted, inputTokens: batch.inputTokens };
  } catch (error) {
    if (error instanceof DatabaseError) {
      const detail = error.code === "42P01"
        ? "Apply the Phase 0 database migration first."
        : `SQLSTATE ${error.code}.`;
      throw new Error(`Could not store embeddings in PostgreSQL. ${detail}`, { cause: error });
    }
    throw error;
  } finally {
    await client.end();
  }
}
