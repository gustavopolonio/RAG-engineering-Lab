import type { Database, QueryDatabase } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { readProjectId } from "../projects/validation.ts";
import { changedConfigurationSections, compareEvaluationSummaries } from "./comparison.ts";
import { readExperimentExecutionMetrics } from "./metrics.service.ts";
import { selectComparedPipelineVersions } from "./pipeline.queries.ts";
import {
  readComparisonBaselineRunId,
  readExperimentExecutionId,
  readExperimentId,
} from "./validation.ts";

export function compareExperimentExecution(
  db: Database,
  project: string,
  id: string,
  execution: string,
  baseline: unknown,
) {
  const projectId = readProjectId(project);
  const experimentId = readExperimentId(id);
  const executionId = readExperimentExecutionId(execution);
  const baselineRunId = readComparisonBaselineRunId(baseline);
  return db.transaction(async (tx) => {
    const metrics = await readExperimentExecutionMetrics(tx, projectId, experimentId, executionId);
    return compareExperimentRuns(tx, projectId, metrics, baselineRunId);
  });
}

export async function compareExperimentRuns(
  tx: QueryDatabase,
  projectId: string,
  metrics: Awaited<ReturnType<typeof readExperimentExecutionMetrics>>,
  baselineRunId: string,
) {
  const versions = await selectComparedPipelineVersions(
    tx,
    projectId,
    metrics.runs.map(({ pipelineVersionId }) => pipelineVersionId),
  );
  const versionsById = new Map(versions.map((version) => [version.pipelineVersionId, version]));
  const runs = metrics.runs.map((run) => {
    const version = versionsById.get(run.pipelineVersionId);
    if (!version) {
      throw new ApiError(404, "PIPELINE_VERSION_NOT_FOUND", "Pipeline version not found.");
    }
    return {
      ...run,
      pipelineName: version.pipelineName,
      version: version.version,
      configuration: version.configuration,
    };
  });
  const baselineRun = runs.find(({ runId }) => runId === baselineRunId);
  if (!baselineRun) {
    throw new ApiError(
      404,
      "EXPERIMENT_BASELINE_RUN_NOT_FOUND",
      "The baseline run does not belong to this experiment execution.",
    );
  }

  return {
    ...metrics,
    baselineRunId,
    runs: runs.map((run) => {
      const isBaseline = run.runId === baselineRunId;
      return {
        ...run,
        changedConfigurationSections: isBaseline
          ? []
          : changedConfigurationSections(run.configuration, baselineRun.configuration),
        deltaFromBaseline: isBaseline
          ? null
          : compareEvaluationSummaries(run.summary, baselineRun.summary),
      };
    }),
  };
}
