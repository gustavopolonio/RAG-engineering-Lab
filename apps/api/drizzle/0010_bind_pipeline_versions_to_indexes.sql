ALTER TABLE "pipeline_versions" ADD COLUMN "index_version_id" uuid;
--> statement-breakpoint
ALTER TABLE "pipeline_versions" ADD CONSTRAINT "pipeline_versions_index_version_id_index_versions_id_fk" FOREIGN KEY ("index_version_id") REFERENCES "index_versions"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "pipeline_versions_index_version_id_idx" ON "pipeline_versions" USING btree ("index_version_id");
