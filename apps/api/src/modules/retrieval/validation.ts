import { z } from "zod";
import { ApiError } from "../../http/errors.ts";
import { resourceId } from "../../http/validation.ts";

const defaultRetrievalTopK = 5;
export const retrievalQuery = z.string().refine((query) => query.trim().length > 0);
export const retrievalOptionsShape = {
  topK: z.int().min(1).max(50).default(defaultRetrievalTopK),
  minSimilarity: z.number().min(-1).max(1).optional(),
};

const indexRunIds = z.array(resourceId.transform((id) => id.toLowerCase())).min(1);
const indexPublicationBody = z.strictObject({ ingestionRunIds: indexRunIds });
const retrievalSearchBody = z.strictObject({
  indexVersionId: resourceId,
  query: retrievalQuery,
  ...retrievalOptionsShape,
});

export function readIndexPublication(body: unknown) {
  const result = indexPublicationBody.safeParse(body);
  if (!result.success) {
    throw new ApiError(
      400,
      "INVALID_INDEX_MEMBERS",
      "Provide ingestionRunIds as a nonempty array of UUIDs.",
    );
  }
  return result.data;
}

export function readRetrievalSearch(body: unknown) {
  const result = retrievalSearchBody.safeParse(body);
  if (!result.success) {
    throw new ApiError(
      400,
      "INVALID_RETRIEVAL_SEARCH",
      "Provide an index version ID and a nonblank query. Optional topK must be an integer from 1 to 50, and minSimilarity must be between -1 and 1.",
    );
  }
  return result.data;
}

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
