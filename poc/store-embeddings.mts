import type { DocumentChunk } from "./chunk-document.mts";
import { countIndexedChunks, getIndexId } from "./corpus-index.mts";
import { withDatabase } from "./database.mts";
import { embedChunks } from "./embed-chunks.mts";

export async function storeEmbeddings(chunks: readonly DocumentChunk[], databaseUrl: string) {
  if (chunks.length === 0) {
    throw new Error("Provide at least one chunk to store.");
  }
  const chunkPositions = new Set(chunks.map(({ filename, startOffset }) => JSON.stringify([filename, startOffset])));
  if (chunkPositions.size !== chunks.length) {
    throw new Error("Each chunk must have a unique source filename and start offset.");
  }

  const indexId = getIndexId(chunks);

  return withDatabase(databaseUrl, async (client) => {
    const storedCount = await countIndexedChunks(client, indexId);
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
  });
}
