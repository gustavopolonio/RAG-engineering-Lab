CREATE TABLE "pipeline_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pipeline_version_id" uuid NOT NULL,
	"index_version_id" uuid NOT NULL,
	"query" text,
	"status" text NOT NULL,
	"outcome" text,
	"failure_code" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deadline_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "pipeline_runs_state" CHECK (
        ("pipeline_runs"."status" = 'running' AND "pipeline_runs"."finished_at" IS NULL AND "pipeline_runs"."outcome" IS NULL AND "pipeline_runs"."failure_code" IS NULL) OR
        ("pipeline_runs"."status" = 'completed' AND "pipeline_runs"."finished_at" IS NOT NULL AND "pipeline_runs"."outcome" IS NOT NULL AND "pipeline_runs"."outcome" IN ('answered', 'insufficient_evidence') AND "pipeline_runs"."failure_code" IS NULL) OR
        ("pipeline_runs"."status" = 'failed' AND "pipeline_runs"."finished_at" IS NOT NULL AND "pipeline_runs"."outcome" IS NULL AND "pipeline_runs"."failure_code" IS NOT NULL)
      )
);
--> statement-breakpoint
ALTER TABLE "pipeline_runs" ADD CONSTRAINT "pipeline_runs_pipeline_version_id_pipeline_versions_id_fk" FOREIGN KEY ("pipeline_version_id") REFERENCES "pipeline_versions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "pipeline_runs" ADD CONSTRAINT "pipeline_runs_index_version_id_index_versions_id_fk" FOREIGN KEY ("index_version_id") REFERENCES "index_versions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "pipeline_runs_version_started_idx" ON "pipeline_runs" USING btree ("pipeline_version_id","started_at");
--> statement-breakpoint
CREATE INDEX "pipeline_runs_index_version_id_idx" ON "pipeline_runs" USING btree ("index_version_id");
