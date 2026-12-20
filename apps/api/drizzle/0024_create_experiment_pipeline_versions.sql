CREATE TABLE "experiment_pipeline_versions" (
	"experiment_id" uuid NOT NULL,
	"pipeline_version_id" uuid NOT NULL,
	CONSTRAINT "experiment_pipeline_versions_pk" PRIMARY KEY("experiment_id","pipeline_version_id")
);
--> statement-breakpoint
ALTER TABLE "experiment_pipeline_versions" ADD CONSTRAINT "experiment_pipeline_versions_experiment_fk" FOREIGN KEY ("experiment_id") REFERENCES "experiments"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "experiment_pipeline_versions" ADD CONSTRAINT "experiment_pipeline_versions_version_fk" FOREIGN KEY ("pipeline_version_id") REFERENCES "pipeline_versions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "experiment_pipeline_versions_pipeline_version_id_idx" ON "experiment_pipeline_versions" USING btree ("pipeline_version_id");
