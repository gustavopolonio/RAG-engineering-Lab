import { randomUUID } from "node:crypto";
import type { Database, QueryDatabase } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { findProject } from "../projects/queries.ts";
import { readProjectId } from "../projects/validation.ts";
import {
  insertEvaluationTestCases,
  insertEvaluationTestCaseSources,
  selectAvailableEvaluationSources,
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
  return submitted.map(
    ({
      caseId,
      question,
      expectedOutcome,
      expectedAnswer,
      expectedRelevantSourceIds,
      category,
      tags,
      scoringConfig,
      safetyConstraint,
    }) => {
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
        expectedRelevantSourceIds:
          expectedRelevantSourceIds === undefined
            ? (previous?.expectedRelevantSourceIds ?? null)
            : expectedRelevantSourceIds,
        category: category === undefined ? (previous?.category ?? null) : category,
        tags: tags ?? previous?.tags ?? [],
        scoringConfig:
          scoringConfig === undefined ? (previous?.scoringConfig ?? null) : scoringConfig,
        safetyConstraint:
          safetyConstraint === undefined ? (previous?.safetyConstraint ?? null) : safetyConstraint,
      };
    },
  );
}

function validateScoringExpectations(cases: EvaluationCaseInput[]) {
  for (const { scoringConfig, expectedAnswer, expectedOutcome } of cases) {
    if (scoringConfig?.method !== "deterministic") continue;
    const requiredField =
      scoringConfig.rule === "exact_match" ? "expectedAnswer" : "expectedOutcome";
    const expectation = scoringConfig.rule === "exact_match" ? expectedAnswer : expectedOutcome;
    if (expectation === null) {
      throw new ApiError(
        400,
        "INVALID_EVALUATION_SCORING_EXPECTATION",
        `The ${scoringConfig.rule} scoring rule requires ${requiredField}.`,
      );
    }
  }
}

async function validateSourceLabels(
  db: QueryDatabase,
  projectId: string,
  cases: EvaluationCaseInput[],
) {
  const documentVersionIds = [
    ...new Set(cases.flatMap((testCase) => testCase.expectedRelevantSourceIds ?? [])),
  ];
  if (documentVersionIds.length === 0) return;
  const available = await selectAvailableEvaluationSources(db, projectId, documentVersionIds);
  if (available.length !== documentVersionIds.length) {
    throw new ApiError(
      400,
      "INVALID_EVALUATION_SOURCE_REFERENCE",
      "Expected relevant sources must be available document versions in this project.",
    );
  }
}

async function saveSnapshotCases(
  db: QueryDatabase,
  versionId: string,
  cases: EvaluationCaseInput[],
) {
  const inserted = await insertEvaluationTestCases(db, versionId, cases);
  const sourceIdsByCase = new Map(
    cases.map(({ caseId, expectedRelevantSourceIds }) => [caseId, expectedRelevantSourceIds]),
  );
  const sources = inserted.flatMap(({ id, caseId }) =>
    (sourceIdsByCase.get(caseId) ?? []).map((documentVersionId) => ({
      testCaseId: id,
      documentVersionId,
    })),
  );
  if (sources.length > 0) await insertEvaluationTestCaseSources(db, sources);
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
    validateScoringExpectations(snapshot);
    await validateSourceLabels(tx, projectId, snapshot);
    const published = await insertNextEvaluationDatasetVersion(tx, datasetId);
    if (snapshot.length > 0) await saveSnapshotCases(tx, published.id, snapshot);
    return published;
  });
}
