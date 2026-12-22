ALTER TABLE "evaluation_runs" ADD COLUMN "experiment_id" uuid;--> statement-breakpoint
ALTER TABLE "evaluation_runs" ADD COLUMN "experiment_execution_id" uuid;--> statement-breakpoint
ALTER TABLE "evaluation_runs" ADD CONSTRAINT "evaluation_runs_experiment_id_experiments_id_fk" FOREIGN KEY ("experiment_id") REFERENCES "experiments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "evaluation_runs_experiment_execution_idx" ON "evaluation_runs" USING btree ("experiment_id","experiment_execution_id");--> statement-breakpoint
ALTER TABLE "evaluation_runs" ADD CONSTRAINT "evaluation_runs_execution_version_unique" UNIQUE("experiment_execution_id","pipeline_version_id");--> statement-breakpoint
ALTER TABLE "evaluation_runs" ADD CONSTRAINT "evaluation_runs_experiment_execution_pair" CHECK (("evaluation_runs"."experiment_id" IS NULL) = ("evaluation_runs"."experiment_execution_id" IS NULL));
