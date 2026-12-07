import { isWithinTokenLimit } from "gpt-tokenizer/encoding/o200k_base";
import type { RetrievedChunk } from "../retrieval/contracts.ts";
import type { GenerationSource } from "./contracts.ts";
import { generationSourceInput } from "./input.ts";

export const defaultContextTokenBudget = 2_500;
const encodeOptions = { disallowedSpecial: new Set<string>() };

export function buildGenerationSources(
  matches: readonly RetrievedChunk[],
  maxContextTokens = defaultContextTokenBudget,
): GenerationSource[] {
  if (!Number.isSafeInteger(maxContextTokens) || maxContextTokens < 1) {
    throw new RangeError("The context token budget must be a positive safe integer.");
  }

  const sources: GenerationSource[] = [];
  for (const { chunkId, documentVersionId, filename, content, startByte, endByte } of matches) {
    sources.push({
      sourceId: `S${sources.length + 1}`,
      chunkId,
      documentVersionId,
      filename,
      content,
      startByte,
      endByte,
    });
    const text = JSON.stringify(generationSourceInput(sources));
    if (isWithinTokenLimit(text, maxContextTokens, encodeOptions) === false) {
      sources.pop();
      break;
    }
  }
  return sources;
}
