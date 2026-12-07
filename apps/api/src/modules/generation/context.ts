import type { RetrievedChunk } from "../retrieval/contracts.ts";
import type { GenerationSource } from "./contracts.ts";

export function buildGenerationSources(matches: readonly RetrievedChunk[]): GenerationSource[] {
  return matches.map(
    ({ chunkId, documentVersionId, filename, content, startByte, endByte }, index) => ({
      sourceId: `S${index + 1}`,
      chunkId,
      documentVersionId,
      filename,
      content,
      startByte,
      endByte,
    }),
  );
}
