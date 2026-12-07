import { z } from "zod";
import { ApiError } from "../../http/errors.ts";
import { resourceId } from "../../http/validation.ts";

const indexRunIds = z.array(resourceId.transform((id) => id.toLowerCase())).min(1);

export function readIndexRunIds(value: readonly string[]) {
  const result = indexRunIds.safeParse(value);
  if (!result.success || new Set(result.data).size !== result.data.length) {
    throw new ApiError(400, "INVALID_INDEX_MEMBERS", "Provide unique ingestion run IDs.");
  }
  return result.data;
}

export function readIndexVersionId(value: string) {
  const result = resourceId.safeParse(value);
  if (!result.success) {
    throw new ApiError(400, "INVALID_INDEX_VERSION_ID", "Index version ID must be a valid UUID.");
  }
  return result.data;
}

export function validateRankingOptions(topK: number, minSimilarity?: number) {
  if (!Number.isSafeInteger(topK) || topK < 1) {
    throw new RangeError("Top-K must be a positive safe integer.");
  }
  if (
    minSimilarity !== undefined &&
    (!Number.isFinite(minSimilarity) || minSimilarity < -1 || minSimilarity > 1)
  ) {
    throw new RangeError("Minimum similarity must be a finite number between -1 and 1.");
  }
}
