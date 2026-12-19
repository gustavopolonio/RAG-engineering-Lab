CREATE TABLE "evaluation_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"evaluation_run_id" uuid NOT NULL,
	"test_case_id" uuid NOT NULL,
	"pipeline_run_id" uuid,
	"status" text NOT NULL,
	"failure_code" text,
	"generation" json,
	"metrics" json,
	"telemetry" json,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "evaluation_results_pipeline_run_id_unique" UNIQUE("pipeline_run_id"),
	CONSTRAINT "evaluation_results_run_case_unique" UNIQUE("evaluation_run_id","test_case_id"),
	CONSTRAINT "evaluation_results_state" CHECK (
        ("evaluation_results"."status" = 'pending' AND "evaluation_results"."started_at" IS NULL AND "evaluation_results"."finished_at" IS NULL AND "evaluation_results"."failure_code" IS NULL AND "evaluation_results"."pipeline_run_id" IS NULL AND "evaluation_results"."generation" IS NULL AND "evaluation_results"."metrics" IS NULL AND "evaluation_results"."telemetry" IS NULL) OR
        ("evaluation_results"."status" = 'running' AND "evaluation_results"."started_at" IS NOT NULL AND "evaluation_results"."finished_at" IS NULL AND "evaluation_results"."failure_code" IS NULL AND "evaluation_results"."generation" IS NULL AND "evaluation_results"."metrics" IS NULL AND "evaluation_results"."telemetry" IS NULL) OR
        ("evaluation_results"."status" = 'completed' AND "evaluation_results"."started_at" IS NOT NULL AND "evaluation_results"."finished_at" IS NOT NULL AND "evaluation_results"."failure_code" IS NULL) OR
        ("evaluation_results"."status" = 'execution_failed' AND "evaluation_results"."started_at" IS NOT NULL AND "evaluation_results"."finished_at" IS NOT NULL AND "evaluation_results"."failure_code" IS NOT NULL AND "evaluation_results"."generation" IS NULL AND "evaluation_results"."metrics" IS NULL) OR
        ("evaluation_results"."status" = 'not_run' AND "evaluation_results"."started_at" IS NULL AND "evaluation_results"."finished_at" IS NOT NULL AND "evaluation_results"."failure_code" IS NOT NULL AND "evaluation_results"."pipeline_run_id" IS NULL AND "evaluation_results"."generation" IS NULL AND "evaluation_results"."metrics" IS NULL AND "evaluation_results"."telemetry" IS NULL)
      )
);
--> statement-breakpoint
CREATE TABLE "evaluation_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"dataset_version_id" uuid NOT NULL,
	"pipeline_version_id" uuid NOT NULL,
	"index_version_id" uuid NOT NULL,
	"concurrency" integer NOT NULL,
	"top_k" integer NOT NULL,
	"status" text NOT NULL,
	"failure_code" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deadline_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"redacted_at" timestamp with time zone,
	CONSTRAINT "evaluation_runs_settings" CHECK ("evaluation_runs"."concurrency" BETWEEN 1 AND 4 AND "evaluation_runs"."top_k" BETWEEN 1 AND 50),
	CONSTRAINT "evaluation_runs_state" CHECK (
        ("evaluation_runs"."status" = 'running' AND "evaluation_runs"."finished_at" IS NULL AND "evaluation_runs"."failure_code" IS NULL AND "evaluation_runs"."redacted_at" IS NULL) OR
        ("evaluation_runs"."status" = 'completed' AND "evaluation_runs"."finished_at" IS NOT NULL AND "evaluation_runs"."failure_code" IS NULL) OR
        ("evaluation_runs"."status" = 'failed' AND "evaluation_runs"."finished_at" IS NOT NULL AND "evaluation_runs"."failure_code" IS NOT NULL)
      )
);
--> statement-breakpoint
ALTER TABLE "evaluation_results" ADD CONSTRAINT "evaluation_results_evaluation_run_id_evaluation_runs_id_fk" FOREIGN KEY ("evaluation_run_id") REFERENCES "evaluation_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluation_results" ADD CONSTRAINT "evaluation_results_test_case_id_evaluation_test_cases_id_fk" FOREIGN KEY ("test_case_id") REFERENCES "evaluation_test_cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluation_results" ADD CONSTRAINT "evaluation_results_pipeline_run_id_pipeline_runs_id_fk" FOREIGN KEY ("pipeline_run_id") REFERENCES "pipeline_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluation_runs" ADD CONSTRAINT "evaluation_runs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluation_runs" ADD CONSTRAINT "evaluation_runs_pipeline_version_id_pipeline_versions_id_fk" FOREIGN KEY ("pipeline_version_id") REFERENCES "pipeline_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluation_runs" ADD CONSTRAINT "evaluation_runs_index_version_id_index_versions_id_fk" FOREIGN KEY ("index_version_id") REFERENCES "index_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluation_runs" ADD CONSTRAINT "evaluation_runs_dataset_version_fk" FOREIGN KEY ("dataset_version_id") REFERENCES "evaluation_dataset_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "evaluation_results_test_case_idx" ON "evaluation_results" USING btree ("test_case_id");--> statement-breakpoint
CREATE INDEX "evaluation_runs_project_started_idx" ON "evaluation_runs" USING btree ("project_id","started_at");--> statement-breakpoint
CREATE INDEX "evaluation_runs_dataset_idx" ON "evaluation_runs" USING btree ("dataset_version_id");--> statement-breakpoint
CREATE INDEX "evaluation_runs_pipeline_idx" ON "evaluation_runs" USING btree ("pipeline_version_id");--> statement-breakpoint
CREATE INDEX "evaluation_runs_index_idx" ON "evaluation_runs" USING btree ("index_version_id");
