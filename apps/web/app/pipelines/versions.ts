import { modelLabel } from "../ui/format";
import type { ChunkingOptions, PipelineVersion } from "./types";

type Configuration = PipelineVersion["configuration"];

export function chunkingSummary(settings: ChunkingOptions[]) {
  const pairs = settings.map(
    ({ sizeTokens, overlapTokens }) => `${sizeTokens} tokens, ${overlapTokens} overlap`,
  );
  return [...new Set(pairs)].join("; ") || "Unavailable";
}

export function versionChunking({ chunking }: Configuration) {
  if (!chunking) return "Unavailable";
  return chunkingSummary("variants" in chunking ? chunking.variants : [chunking]);
}

export function minimumSimilarity({ retrieval }: Configuration) {
  if (!retrieval) return "Unavailable";
  return retrieval.minSimilarity ?? "No cutoff";
}

export function describeChanges(version: PipelineVersion, previous?: PipelineVersion) {
  if (!previous) return "This is the first version.";
  const before = previous.configuration;
  const after = version.configuration;
  const changes: string[] = [];
  function compare(label: string, from: string | number, to: string | number) {
    if (from !== to) changes.push(`${label} went from ${from} to ${to}`);
  }
  compare("Top K", before.retrieval?.topK ?? "unset", after.retrieval?.topK ?? "unset");
  compare(
    "Minimum similarity",
    String(minimumSimilarity(before)).toLowerCase(),
    String(minimumSimilarity(after)).toLowerCase(),
  );
  compare("Chunking", versionChunking(before), versionChunking(after));
  compare(
    "Generation model",
    modelLabel(before.generation?.model),
    modelLabel(after.generation?.model),
  );
  compare(
    "Embedding model",
    before.embedding?.model ?? "unavailable",
    after.embedding?.model ?? "unavailable",
  );
  if (before.prompt?.customInstructions !== after.prompt?.customInstructions) {
    changes.push("Prompt instructions changed");
  }
  if (before.prompt && after.prompt && before.prompt.version !== after.prompt.version) {
    compare("Prompt version", before.prompt.version, after.prompt.version);
  }
  if (version.indexVersionId !== previous.indexVersionId) {
    changes.push("It uses another index version");
  }
  if (changes.length === 0) return `Same settings as version ${previous.version}.`;
  return `Changed from version ${previous.version}: ${changes.join(". ")}.`;
}
