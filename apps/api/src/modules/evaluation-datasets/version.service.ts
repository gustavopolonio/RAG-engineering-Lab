import { randomUUID } from "node:crypto";
import type { Database, QueryDatabase } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { findProject } from "../projects/queries.ts";
import { readProjectId } from "../projects/validation.ts";
import {
  insertEvaluationTestCases,
  selectEvaluationTestCases,
  type EvaluationCaseInput,
} from "./case.queries.ts";
import { requireEvaluationDataset } from "./service.ts";
import {
  readEvaluationDatasetId,
  readEvaluationDatasetVersionId,
  readEvaluationDatasetVersionPublication,
} from "./validation.ts";
import {
  findEvaluationDatasetVersion,
  insertNextEvaluationDatasetVersion,
  selectEvaluationDatasetVersions,
} from "./version.queries.ts";

export async function listEvaluationDatasetVersions(
  db: Database,
  project: string,
  dataset: string,
) {
  const datasetId = readEvaluationDatasetId(dataset);
  await requireEvaluationDataset(db, readProjectId(project), datasetId);
  return selectEvaluationDatasetVersions(db, datasetId);
}

export async function getEvaluationDatasetVersion(
  db: Database,
  project: string,
  dataset: string,
  version: string,
) {
  const projectId = readProjectId(project);
  const datasetId = readEvaluationDatasetId(dataset);
  const versionId = readEvaluationDatasetVersionId(version);
  await requireEvaluationDataset(db, projectId, datasetId);
  return requireDatasetVersion(db, datasetId, versionId);
}

async function requireDatasetVersion(db: QueryDatabase, datasetId: string, versionId: string) {
  const found = await findEvaluationDatasetVersion(db, datasetId, versionId);
  if (!found) {
    throw new ApiError(404, "EVALUATION_DATASET_VERSION_NOT_FOUND", "Dataset version not found.");
  }
  return found;
}

function prepareCases(
  baseCases: EvaluationCaseInput[],
  submitted: ReturnType<typeof readEvaluationDatasetVersionPublication>["cases"],
) {
  if (submitted === undefined) return baseCases;
  const availableCases = new Map(baseCases.map((testCase) => [testCase.caseId, testCase]));
  return submitted.map(({ caseId, question, expectedOutcome, expectedAnswer }) => {
    const previous = caseId ? availableCases.get(caseId) : undefined;
    if (caseId && !availableCases.delete(caseId)) {
      throw new ApiError(
        400,
        "INVALID_EVALUATION_TEST_CASE_REFERENCE",
        "Each supplied case ID must appear only once and belong to the base dataset version.",
      );
    }
    return {
      caseId: caseId ?? randomUUID(),
      question,
      expectedOutcome:
        expectedOutcome === undefined ? (previous?.expectedOutcome ?? null) : expectedOutcome,
      expectedAnswer:
        expectedAnswer === undefined ? (previous?.expectedAnswer ?? null) : expectedAnswer,
    };
  });
}

export function publishEvaluationDatasetVersion(
  db: Database,
  project: string,
  dataset: string,
  body: unknown,
) {
  const projectId = readProjectId(project);
  const datasetId = readEvaluationDatasetId(dataset);
  const { baseVersionId, cases } = readEvaluationDatasetVersionPublication(body);
  return db.transaction(async (tx) => {
    // Match project deletion's lock order before serializing publications on the dataset.
    await findProject(tx, projectId, "key share");
    await requireEvaluationDataset(tx, projectId, datasetId, "update");
    const baseVersion =
      baseVersionId && (await requireDatasetVersion(tx, datasetId, baseVersionId));
    const baseCases = baseVersion ? await selectEvaluationTestCases(tx, baseVersion.id) : [];
    const snapshot = prepareCases(baseCases, cases);
    const published = await insertNextEvaluationDatasetVersion(tx, datasetId);
    if (snapshot.length > 0) await insertEvaluationTestCases(tx, published.id, snapshot);
    return published;
  });
}
