import { createHash } from "node:crypto";
import type { Client } from "pg";
import { defaultChunkOptions, type DocumentChunk } from "./chunk-document.mts";
import { embeddingSettings } from "./embed-chunks.mts";

export function getIndexId(chunks: readonly DocumentChunk[]): string {
  return createHash("sha256")
    .update(JSON.stringify({ chunking: defaultChunkOptions, embedding: embeddingSettings, chunks }))
    .digest("hex");
}

export async function countIndexedChunks(client: Client, indexId: string): Promise<number> {
  const result = await client.query<{ count: number }>(
    "SELECT count(*)::int AS count FROM poc_chunk_embeddings WHERE index_id = $1",
    [indexId],
  );
  return result.rows[0].count;
}
