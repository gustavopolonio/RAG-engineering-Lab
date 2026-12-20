ALTER TABLE "experiments" ADD COLUMN "dataset_version_id" uuid;--> statement-breakpoint
ALTER TABLE "experiments" ADD COLUMN "dataset_version_locked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "experiments" ADD CONSTRAINT "experiments_dataset_version_fk" FOREIGN KEY ("dataset_version_id") REFERENCES "evaluation_dataset_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "experiments_dataset_version_id_idx" ON "experiments" USING btree ("dataset_version_id");--> statement-breakpoint
ALTER TABLE "experiments" ADD CONSTRAINT "experiments_locked_dataset_version" CHECK ("experiments"."dataset_version_locked_at" IS NULL OR "experiments"."dataset_version_id" IS NOT NULL);
