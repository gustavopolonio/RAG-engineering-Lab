import type { DocumentChunk } from "./chunk-document.mts";
import { countIndexedChunks, getIndexId } from "./corpus-index.mts";
import { withDatabase } from "./database.mts";
import { embedTexts } from "./embed-chunks.mts";

export interface ChunkMatch extends DocumentChunk {
  distance: number;
}

const topK = 5;

export async function searchChunks(question: string, chunks: readonly DocumentChunk[], databaseUrl: string) {
  const query = question.trim();
  if (query.length === 0) {
    throw new Error("Enter a question to search for.");
  }

  const indexId = getIndexId(chunks);

  return withDatabase(databaseUrl, async (client) => {
    const storedCount = await countIndexedChunks(client, indexId);
    if (storedCount === 0) {
      throw new Error("The current corpus has no stored vectors. Run --store first.");
    }
    if (storedCount !== chunks.length) {
      throw new Error("The stored index has an unexpected chunk count.");
    }
    if (!process.env.OPENAI_API_KEY?.trim()) {
      throw new Error("Set OPENAI_API_KEY to embed the question.");
    }

    const { model, dimensions, inputTokens, vectors } = await embedTexts([query]);
    const { rows: matches } = await client.query<ChunkMatch>(
      `SELECT filename, start_offset AS "startOffset", end_offset AS "endOffset", content,
              embedding <=> $2::vector AS distance
       FROM poc_chunk_embeddings
       WHERE index_id = $1
       ORDER BY distance, filename, start_offset
       LIMIT $3`,
      [indexId, JSON.stringify(vectors[0]), topK],
    );

    return { indexId, model, dimensions, inputTokens, topK, matches };
  });
}
