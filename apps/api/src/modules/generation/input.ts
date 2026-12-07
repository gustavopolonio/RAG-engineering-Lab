import type { GenerationSource } from "./contracts.ts";

export function generationSourceInput(sources: readonly GenerationSource[]) {
  return sources.map(({ sourceId, content }) => ({ sourceId, content }));
}
