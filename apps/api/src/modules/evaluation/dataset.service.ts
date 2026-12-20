import type { QueryDatabase } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import {
  selectAvailableEvaluationSources,
  selectEvaluationTestCases,
} from "../evaluation-datasets/case.queries.ts";

const maxBatchCases = 50;

export async function requireAvailableSources(db: QueryDatabase, projectId: string, ids: string[]) {
  if (ids.length === 0) return [];
  const available = await selectAvailableEvaluationSources(db, projectId, ids);
  if (available.length !== ids.length) {
    throw new ApiError(
      409,
      "EVALUATION_SOURCES_UNAVAILABLE",
      "Publish a dataset version with available source labels.",
    );
  }
  return available;
}

export async function prepareEvaluationCases(
  db: QueryDatabase,
  projectId: string,
  datasetVersionId: string,
) {
  const cases = await selectEvaluationTestCases(db, datasetVersionId, maxBatchCases + 1);
  if (cases.length === 0 || cases.length > maxBatchCases) {
    throw new ApiError(
      400,
      "INVALID_EVALUATION_BATCH_SIZE",
      `Select a dataset version with 1 to ${maxBatchCases} cases.`,
    );
  }
  const expectedSources = [
    ...new Set(cases.flatMap(({ expectedRelevantSourceIds }) => expectedRelevantSourceIds ?? [])),
  ];
  const labeledSources = await requireAvailableSources(db, projectId, expectedSources);
  return { cases, expectedSources, labeledSources };
}
