import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  json,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
  vector,
} from "drizzle-orm/pg-core";
import type { CaseScoringConfig } from "../modules/evaluation-datasets/validation.ts";
import type {
  EvaluationTelemetry,
  StoredEvaluationMetrics,
} from "../modules/evaluation/contracts.ts";
import { judgeModels, judgeSettings } from "../modules/evaluation/judge-settings.ts";
import type { GenerationResult } from "../modules/generation/contracts.ts";

export const projects = pgTable("projects", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const experiments = pgTable(
  "experiments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    datasetVersionId: uuid("dataset_version_id"),
    datasetVersionLockedAt: timestamp("dataset_version_locked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("experiments_project_id_idx").on(table.projectId),
    index("experiments_dataset_version_id_idx").on(table.datasetVersionId),
    foreignKey({
      name: "experiments_dataset_version_fk",
      columns: [table.datasetVersionId],
      foreignColumns: [evaluationDatasetVersions.id],
    }).onDelete("no action"),
    check(
      "experiments_locked_dataset_version",
      sql`${table.datasetVersionLockedAt} IS NULL OR ${table.datasetVersionId} IS NOT NULL`,
    ),
  ],
);

export const evaluationDatasets = pgTable(
  "evaluation_datasets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("evaluation_datasets_project_id_idx").on(table.projectId)],
);

export const evaluationDatasetVersions = pgTable(
  "evaluation_dataset_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    datasetId: uuid("dataset_id").notNull(),
    version: integer("version").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      name: "evaluation_dataset_versions_dataset_fk",
      columns: [table.datasetId],
      foreignColumns: [evaluationDatasets.id],
    }).onDelete("cascade"),
    unique().on(table.datasetId, table.version),
    check("evaluation_dataset_versions_positive_version", sql`${table.version} > 0`),
  ],
);

export const evaluationTestCases = pgTable(
  "evaluation_test_cases",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    datasetVersionId: uuid("dataset_version_id").notNull(),
    caseId: uuid("case_id").notNull(),
    question: text("question").notNull(),
    expectedOutcome: text("expected_outcome", { enum: ["answered", "insufficient_evidence"] }),
    expectedAnswer: text("expected_answer"),
    relevantSourcesLabeled: boolean("relevant_sources_labeled").default(false).notNull(),
    category: text("category"),
    scoringConfig: jsonb("scoring_config").$type<CaseScoringConfig>(),
    safetyConstraint: text("safety_constraint"),
    tags: text("tags")
      .array()
      .default(sql`ARRAY[]::text[]`)
      .notNull(),
    position: integer("position").notNull(),
  },
  (table) => [
    foreignKey({
      name: "evaluation_test_cases_dataset_version_fk",
      columns: [table.datasetVersionId],
      foreignColumns: [evaluationDatasetVersions.id],
    }).onDelete("cascade"),
    unique().on(table.datasetVersionId, table.caseId),
    unique().on(table.datasetVersionId, table.position),
    check("evaluation_test_cases_nonnegative_position", sql`${table.position} >= 0`),
    check(
      "evaluation_test_cases_expected_outcome",
      sql`${table.expectedOutcome} IN ('answered', 'insufficient_evidence')`,
    ),
  ],
);

export const pipelines = pgTable(
  "pipelines",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("pipelines_project_id_idx").on(table.projectId)],
);

export const pipelineVersions = pgTable(
  "pipeline_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    pipelineId: uuid("pipeline_id")
      .notNull()
      .references(() => pipelines.id, { onDelete: "cascade" }),
    indexVersionId: uuid("index_version_id").references(() => indexVersions.id),
    version: integer("version").notNull(),
    configuration: jsonb("configuration").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique().on(table.pipelineId, table.version),
    index("pipeline_versions_index_version_id_idx").on(table.indexVersionId),
    check("pipeline_versions_positive_version", sql`${table.version} > 0`),
  ],
);

export const experimentPipelineVersions = pgTable(
  "experiment_pipeline_versions",
  {
    experimentId: uuid("experiment_id").notNull(),
    pipelineVersionId: uuid("pipeline_version_id").notNull(),
  },
  (table) => [
    primaryKey({
      name: "experiment_pipeline_versions_pk",
      columns: [table.experimentId, table.pipelineVersionId],
    }),
    foreignKey({
      name: "experiment_pipeline_versions_experiment_fk",
      columns: [table.experimentId],
      foreignColumns: [experiments.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "experiment_pipeline_versions_version_fk",
      columns: [table.pipelineVersionId],
      foreignColumns: [pipelineVersions.id],
    }).onDelete("cascade"),
    index("experiment_pipeline_versions_pipeline_version_id_idx").on(table.pipelineVersionId),
  ],
);

export const pipelineRuns = pgTable(
  "pipeline_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    pipelineVersionId: uuid("pipeline_version_id")
      .notNull()
      .references(() => pipelineVersions.id, { onDelete: "cascade" }),
    indexVersionId: uuid("index_version_id")
      .notNull()
      .references(() => indexVersions.id, { onDelete: "cascade" }),
    query: text("query"),
    status: text("status", { enum: ["running", "completed", "failed"] }).notNull(),
    outcome: text("outcome", { enum: ["answered", "insufficient_evidence"] }),
    failureCode: text("failure_code"),
    startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
    deadlineAt: timestamp("deadline_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [
    index("pipeline_runs_version_started_idx").on(table.pipelineVersionId, table.startedAt),
    index("pipeline_runs_index_version_id_idx").on(table.indexVersionId),
    check(
      "pipeline_runs_state",
      sql`
        (${table.status} = 'running' AND ${table.finishedAt} IS NULL AND ${table.outcome} IS NULL AND ${table.failureCode} IS NULL) OR
        (${table.status} = 'completed' AND ${table.finishedAt} IS NOT NULL AND ${table.outcome} IS NOT NULL AND ${table.outcome} IN ('answered', 'insufficient_evidence') AND ${table.failureCode} IS NULL) OR
        (${table.status} = 'failed' AND ${table.finishedAt} IS NOT NULL AND ${table.outcome} IS NULL AND ${table.failureCode} IS NOT NULL)
      `,
    ),
  ],
);

export const pipelineRunStages = pgTable(
  "pipeline_run_stages",
  {
    runId: uuid("run_id")
      .notNull()
      .references(() => pipelineRuns.id, { onDelete: "cascade" }),
    stage: text("stage", { enum: ["retrieval", "context", "generation"] }).notNull(),
    status: text("status", {
      enum: ["pending", "running", "completed", "failed", "skipped"],
    }).notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    reasonCode: text("reason_code"),
    details: json("details"),
  },
  (table) => [
    primaryKey({ columns: [table.runId, table.stage] }),
    check(
      "pipeline_run_stages_kind",
      sql`${table.stage} IN ('retrieval', 'context', 'generation')`,
    ),
    check(
      "pipeline_run_stages_state",
      sql`
        (${table.status} = 'pending' AND ${table.startedAt} IS NULL AND ${table.finishedAt} IS NULL AND ${table.reasonCode} IS NULL AND ${table.details} IS NULL) OR
        (${table.status} = 'running' AND ${table.startedAt} IS NOT NULL AND ${table.finishedAt} IS NULL AND ${table.reasonCode} IS NULL AND ${table.details} IS NULL) OR
        (${table.status} = 'completed' AND ${table.startedAt} IS NOT NULL AND ${table.finishedAt} IS NOT NULL AND ${table.reasonCode} IS NULL) OR
        (${table.status} = 'failed' AND ${table.startedAt} IS NOT NULL AND ${table.finishedAt} IS NOT NULL AND ${table.reasonCode} IS NOT NULL AND ${table.details} IS NULL) OR
        (${table.status} = 'skipped' AND ${table.startedAt} IS NULL AND ${table.finishedAt} IS NOT NULL AND ${table.reasonCode} IS NOT NULL AND ${table.details} IS NULL)
      `,
    ),
  ],
);

export const evaluationRuns = pgTable(
  "evaluation_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    experimentId: uuid("experiment_id").references(() => experiments.id, { onDelete: "cascade" }),
    experimentExecutionId: uuid("experiment_execution_id"),
    datasetVersionId: uuid("dataset_version_id").notNull(),
    pipelineVersionId: uuid("pipeline_version_id")
      .notNull()
      .references(() => pipelineVersions.id, { onDelete: "cascade" }),
    indexVersionId: uuid("index_version_id")
      .notNull()
      .references(() => indexVersions.id, { onDelete: "cascade" }),
    concurrency: integer("concurrency").notNull(),
    judgeModel: text("judge_model", { enum: judgeModels }).default(judgeSettings.model).notNull(),
    topK: integer("top_k").notNull(),
    status: text("status", { enum: ["running", "completed", "failed"] }).notNull(),
    failureCode: text("failure_code"),
    startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
    deadlineAt: timestamp("deadline_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    redactedAt: timestamp("redacted_at", { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: "evaluation_runs_dataset_version_fk",
      columns: [table.datasetVersionId],
      foreignColumns: [evaluationDatasetVersions.id],
    }).onDelete("cascade"),
    index("evaluation_runs_project_started_idx").on(table.projectId, table.startedAt),
    index("evaluation_runs_experiment_execution_idx").on(
      table.experimentId,
      table.experimentExecutionId,
    ),
    unique("evaluation_runs_execution_version_unique").on(
      table.experimentExecutionId,
      table.pipelineVersionId,
    ),
    check(
      "evaluation_runs_experiment_execution_pair",
      sql`(${table.experimentId} IS NULL) = (${table.experimentExecutionId} IS NULL)`,
    ),
    index("evaluation_runs_dataset_idx").on(table.datasetVersionId),
    index("evaluation_runs_pipeline_idx").on(table.pipelineVersionId),
    index("evaluation_runs_index_idx").on(table.indexVersionId),
    check(
      "evaluation_runs_settings",
      sql`${table.concurrency} BETWEEN 1 AND 4 AND ${table.topK} BETWEEN 1 AND 50`,
    ),
    check(
      "evaluation_runs_state",
      sql`
        (${table.status} = 'running' AND ${table.finishedAt} IS NULL AND ${table.failureCode} IS NULL AND ${table.redactedAt} IS NULL) OR
        (${table.status} = 'completed' AND ${table.finishedAt} IS NOT NULL AND ${table.failureCode} IS NULL) OR
        (${table.status} = 'failed' AND ${table.finishedAt} IS NOT NULL AND ${table.failureCode} IS NOT NULL)
      `,
    ),
  ],
);

export const evaluationResults = pgTable(
  "evaluation_results",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    evaluationRunId: uuid("evaluation_run_id")
      .notNull()
      .references(() => evaluationRuns.id, { onDelete: "cascade" }),
    testCaseId: uuid("test_case_id")
      .notNull()
      .references(() => evaluationTestCases.id, { onDelete: "cascade" }),
    pipelineRunId: uuid("pipeline_run_id")
      .unique()
      .references(() => pipelineRuns.id, { onDelete: "set null" }),
    status: text("status", {
      enum: ["pending", "running", "completed", "execution_failed", "not_run"],
    }).notNull(),
    failureCode: text("failure_code"),
    generation: json("generation").$type<GenerationResult>(),
    metrics: json("metrics").$type<StoredEvaluationMetrics>(),
    telemetry: json("telemetry").$type<EvaluationTelemetry>(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [
    unique("evaluation_results_run_case_unique").on(table.evaluationRunId, table.testCaseId),
    index("evaluation_results_test_case_idx").on(table.testCaseId),
    check(
      "evaluation_results_state",
      sql`
        (${table.status} = 'pending' AND ${table.startedAt} IS NULL AND ${table.finishedAt} IS NULL AND ${table.failureCode} IS NULL AND ${table.pipelineRunId} IS NULL AND ${table.generation} IS NULL AND ${table.metrics} IS NULL AND ${table.telemetry} IS NULL) OR
        (${table.status} = 'running' AND ${table.startedAt} IS NOT NULL AND ${table.finishedAt} IS NULL AND ${table.failureCode} IS NULL AND ${table.generation} IS NULL AND ${table.metrics} IS NULL AND ${table.telemetry} IS NULL) OR
        (${table.status} = 'completed' AND ${table.startedAt} IS NOT NULL AND ${table.finishedAt} IS NOT NULL AND ${table.failureCode} IS NULL) OR
        (${table.status} = 'execution_failed' AND ${table.startedAt} IS NOT NULL AND ${table.finishedAt} IS NOT NULL AND ${table.failureCode} IS NOT NULL AND ${table.generation} IS NULL AND ${table.metrics} IS NULL) OR
        (${table.status} = 'not_run' AND ${table.startedAt} IS NULL AND ${table.finishedAt} IS NOT NULL AND ${table.failureCode} IS NOT NULL AND ${table.pipelineRunId} IS NULL AND ${table.generation} IS NULL AND ${table.metrics} IS NULL AND ${table.telemetry} IS NULL)
      `,
    ),
  ],
);

export const evaluationResultReviews = pgTable(
  "evaluation_result_reviews",
  {
    evaluationResultId: uuid("evaluation_result_id")
      .notNull()
      .references(() => evaluationResults.id, { onDelete: "cascade" }),
    metric: text("metric", { enum: ["accuracy", "faithfulness", "safety"] }).notNull(),
    verdict: text("verdict", { enum: ["pass", "fail"] }).notNull(),
    reason: text("reason").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.evaluationResultId, table.metric] }),
    check(
      "evaluation_review_metric",
      sql`${table.metric} IN ('accuracy', 'faithfulness', 'safety')`,
    ),
    check("evaluation_review_verdict", sql`${table.verdict} IN ('pass', 'fail')`),
    check("evaluation_review_reason", sql`length(trim(${table.reason})) > 0`),
  ],
);

export const knowledgeBases = pgTable(
  "knowledge_bases",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("knowledge_bases_project_id_idx").on(table.projectId)],
);

export const documents = pgTable(
  "documents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    knowledgeBaseId: uuid("knowledge_base_id")
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: "restrict" }),
    uploadContentHash: text("upload_content_hash"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("documents_knowledge_base_id_idx").on(table.knowledgeBaseId),
    unique("documents_knowledge_base_upload_hash_unique").on(
      table.knowledgeBaseId,
      table.uploadContentHash,
    ),
  ],
);

export const documentVersions = pgTable(
  "document_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    filename: text("filename").notNull(),
    mediaType: text("media_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    storageKey: uuid("storage_key").notNull().unique(),
    contentHash: text("content_hash").notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    storageCleanedAt: timestamp("storage_cleaned_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [unique().on(table.documentId, table.version)],
);

export const evaluationTestCaseSources = pgTable(
  "evaluation_test_case_sources",
  {
    testCaseId: uuid("test_case_id").notNull(),
    documentVersionId: uuid("document_version_id").notNull(),
  },
  (table) => [
    primaryKey({
      name: "evaluation_test_case_sources_pk",
      columns: [table.testCaseId, table.documentVersionId],
    }),
    foreignKey({
      name: "evaluation_test_case_sources_case_fk",
      columns: [table.testCaseId],
      foreignColumns: [evaluationTestCases.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "evaluation_test_case_sources_document_version_fk",
      columns: [table.documentVersionId],
      foreignColumns: [documentVersions.id],
    }).onDelete("restrict"),
    index("evaluation_test_case_sources_document_version_idx").on(table.documentVersionId),
  ],
);

export const documentChunks = pgTable(
  "document_chunks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    documentVersionId: uuid("document_version_id")
      .notNull()
      .references(() => documentVersions.id, { onDelete: "cascade" }),
    processingVersion: text("processing_version").notNull(),
    embeddingModel: text("embedding_model").notNull(),
    sizeTokens: bigint("size_tokens", { mode: "number" }).notNull(),
    overlapTokens: bigint("overlap_tokens", { mode: "number" }).notNull(),
    position: integer("position").notNull(),
    content: text("content").notNull(),
    startByte: integer("start_byte").notNull(),
    endByte: integer("end_byte").notNull(),
    startToken: integer("start_token").notNull(),
    endToken: integer("end_token").notNull(),
    tokenCount: integer("token_count").notNull(),
    embedding: vector("embedding", { dimensions: 1536 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("document_chunks_settings_position_unique").on(
      table.documentVersionId,
      table.processingVersion,
      table.embeddingModel,
      table.sizeTokens,
      table.overlapTokens,
      table.position,
    ),
    check(
      "document_chunks_valid_settings",
      sql`${table.sizeTokens} > ${table.overlapTokens} AND ${table.overlapTokens} >= 0`,
    ),
    check(
      "document_chunks_valid_ranges",
      sql`${table.position} >= 0 AND ${table.startByte} >= 0 AND ${table.endByte} > ${table.startByte} AND ${table.startToken} >= 0 AND ${table.endToken} > ${table.startToken} AND ${table.tokenCount} > 0 AND ${table.tokenCount} <= ${table.sizeTokens}`,
    ),
  ],
);

export const documentIngestionRuns = pgTable(
  "document_ingestion_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    documentVersionId: uuid("document_version_id")
      .notNull()
      .references(() => documentVersions.id, { onDelete: "cascade" }),
    processingVersion: text("processing_version").notNull(),
    embeddingModel: text("embedding_model").notNull(),
    sizeTokens: bigint("size_tokens", { mode: "number" }).notNull(),
    overlapTokens: bigint("overlap_tokens", { mode: "number" }).notNull(),
    status: text("status", { enum: ["processing", "ready", "failed"] }).notNull(),
    stage: text("stage", { enum: ["chunking", "embedding", "storing", "complete"] }).notNull(),
    failureReason: text("failure_reason", { enum: ["processing_failed", "interrupted"] }),
    chunkCount: integer("chunk_count"),
    reused: boolean("reused"),
    startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
    deadlineAt: timestamp("deadline_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [
    index("document_ingestion_runs_version_started_idx").on(
      table.documentVersionId,
      table.startedAt,
    ),
    check(
      "document_ingestion_runs_state",
      sql`
      (${table.status} = 'processing' AND ${table.stage} IN ('chunking', 'embedding', 'storing') AND ${table.finishedAt} IS NULL AND ${table.failureReason} IS NULL AND ${table.chunkCount} IS NULL AND ${table.reused} IS NULL) OR
      (${table.status} = 'ready' AND ${table.stage} = 'complete' AND ${table.finishedAt} IS NOT NULL AND ${table.failureReason} IS NULL AND ${table.chunkCount} IS NOT NULL AND ${table.chunkCount} > 0 AND ${table.reused} IS NOT NULL) OR
      (${table.status} = 'failed' AND ${table.stage} IN ('chunking', 'embedding', 'storing') AND ${table.finishedAt} IS NOT NULL AND ${table.failureReason} IS NOT NULL AND ${table.failureReason} IN ('processing_failed', 'interrupted') AND ${table.chunkCount} IS NULL AND ${table.reused} IS NULL)
    `,
    ),
  ],
);

export const indexVersions = pgTable(
  "index_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    knowledgeBaseId: uuid("knowledge_base_id")
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: "cascade" }),
    embeddingModel: text("embedding_model").notNull(),
    dimensions: integer("dimensions").notNull(),
    fingerprint: text("fingerprint").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique().on(table.knowledgeBaseId, table.fingerprint),
    check("index_versions_positive_dimensions", sql`${table.dimensions} > 0`),
  ],
);

export const indexVersionMembers = pgTable(
  "index_version_members",
  {
    indexVersionId: uuid("index_version_id")
      .notNull()
      .references(() => indexVersions.id, { onDelete: "cascade" }),
    ingestionRunId: uuid("ingestion_run_id")
      .notNull()
      .references(() => documentIngestionRuns.id, { onDelete: "restrict" }),
  },
  (table) => [primaryKey({ columns: [table.indexVersionId, table.ingestionRunId] })],
);
