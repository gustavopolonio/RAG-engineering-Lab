import type { Database, QueryDatabase } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { prepareEvaluationCases } from "../evaluation/dataset.service.ts";
import { findProject } from "../projects/queries.ts";
import { readProjectId } from "../projects/validation.ts";
import { findProjectDatasetVersion } from "./dataset.queries.ts";
import { setExperimentDatasetVersion } from "./queries.ts";
import { requireExperiment } from "./service.ts";
import { readExperimentDatasetVersionId, readExperimentId } from "./validation.ts";

export async function requireProjectDatasetVersion(
  db: QueryDatabase,
  projectId: string,
  datasetVersionId: string,
  lock?: "key share",
) {
  const version = await findProjectDatasetVersion(db, projectId, datasetVersionId, lock);
  if (!version) {
    throw new ApiError(404, "EVALUATION_DATASET_VERSION_NOT_FOUND", "Dataset version not found.");
  }
  return version;
}

export function getExperimentDatasetVersion(db: Database, project: string, id: string) {
  const projectId = readProjectId(project);
  const experimentId = readExperimentId(id);
  return db.transaction(
    async (tx) => {
      const experiment = await requireExperiment(tx, projectId, experimentId);
      return experiment.datasetVersionId
        ? requireProjectDatasetVersion(tx, projectId, experiment.datasetVersionId)
        : null;
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

export function selectExperimentDatasetVersion(
  db: Database,
  project: string,
  id: string,
  body: unknown,
) {
  const projectId = readProjectId(project);
  const experimentId = readExperimentId(id);
  const datasetVersionId = readExperimentDatasetVersionId(body);
  return db.transaction(async (tx) => {
    await findProject(tx, projectId, "key share");
    const experiment = await requireExperiment(tx, projectId, experimentId, "no key update");
    if (experiment.datasetVersionLockedAt && datasetVersionId !== experiment.datasetVersionId) {
      throw new ApiError(
        409,
        "EXPERIMENT_DATASET_VERSION_LOCKED",
        "Create a new experiment to compare against another dataset version.",
      );
    }
    const version = datasetVersionId
      ? await requireProjectDatasetVersion(tx, projectId, datasetVersionId, "key share")
      : null;
    if (experiment.datasetVersionLockedAt) return version;
    if (version) await prepareEvaluationCases(tx, projectId, version.datasetVersionId);
    await setExperimentDatasetVersion(tx, projectId, experimentId, datasetVersionId);
    return version;
  });
}
