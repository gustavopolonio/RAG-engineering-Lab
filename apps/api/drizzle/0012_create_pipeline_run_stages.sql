CREATE TABLE "pipeline_run_stages" (
	"run_id" uuid NOT NULL,
	"stage" text NOT NULL,
	"status" text NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"reason_code" text,
	"details" json,
	CONSTRAINT "pipeline_run_stages_run_id_stage_pk" PRIMARY KEY("run_id","stage"),
	CONSTRAINT "pipeline_run_stages_kind" CHECK ("pipeline_run_stages"."stage" IN ('retrieval', 'context', 'generation')),
	CONSTRAINT "pipeline_run_stages_state" CHECK (
        ("pipeline_run_stages"."status" = 'pending' AND "pipeline_run_stages"."started_at" IS NULL AND "pipeline_run_stages"."finished_at" IS NULL AND "pipeline_run_stages"."reason_code" IS NULL AND "pipeline_run_stages"."details" IS NULL) OR
        ("pipeline_run_stages"."status" = 'running' AND "pipeline_run_stages"."started_at" IS NOT NULL AND "pipeline_run_stages"."finished_at" IS NULL AND "pipeline_run_stages"."reason_code" IS NULL AND "pipeline_run_stages"."details" IS NULL) OR
        ("pipeline_run_stages"."status" = 'completed' AND "pipeline_run_stages"."started_at" IS NOT NULL AND "pipeline_run_stages"."finished_at" IS NOT NULL AND "pipeline_run_stages"."reason_code" IS NULL) OR
        ("pipeline_run_stages"."status" = 'failed' AND "pipeline_run_stages"."started_at" IS NOT NULL AND "pipeline_run_stages"."finished_at" IS NOT NULL AND "pipeline_run_stages"."reason_code" IS NOT NULL AND "pipeline_run_stages"."details" IS NULL) OR
        ("pipeline_run_stages"."status" = 'skipped' AND "pipeline_run_stages"."started_at" IS NULL AND "pipeline_run_stages"."finished_at" IS NOT NULL AND "pipeline_run_stages"."reason_code" IS NOT NULL AND "pipeline_run_stages"."details" IS NULL)
      )
);
--> statement-breakpoint
ALTER TABLE "pipeline_run_stages" ADD CONSTRAINT "pipeline_run_stages_run_id_pipeline_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "pipeline_runs"("id") ON DELETE cascade ON UPDATE no action;
