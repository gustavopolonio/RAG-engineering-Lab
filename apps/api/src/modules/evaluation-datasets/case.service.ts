import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { findEvaluationTestCase, selectEvaluationTestCases } from "./case.queries.ts";
import { readEvaluationTestCaseId } from "./validation.ts";
import { getEvaluationDatasetVersion } from "./version.service.ts";

export async function listEvaluationTestCases(
  db: Database,
  projectId: string,
  datasetId: string,
  versionId: string,
) {
  const version = await getEvaluationDatasetVersion(db, projectId, datasetId, versionId);
  return selectEvaluationTestCases(db, version.id);
}

export async function getEvaluationTestCase(
  db: Database,
  projectId: string,
  datasetId: string,
  versionId: string,
  id: string,
) {
  const caseId = readEvaluationTestCaseId(id);
  const version = await getEvaluationDatasetVersion(db, projectId, datasetId, versionId);
  const testCase = await findEvaluationTestCase(db, version.id, caseId);
  if (!testCase) throw new ApiError(404, "EVALUATION_TEST_CASE_NOT_FOUND", "Test case not found.");
  return testCase;
}
