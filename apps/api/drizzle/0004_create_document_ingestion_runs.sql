CREATE TABLE "document_ingestion_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_version_id" uuid NOT NULL,
	"processing_version" text NOT NULL,
	"embedding_model" text NOT NULL,
	"size_tokens" bigint NOT NULL,
	"overlap_tokens" bigint NOT NULL,
	"status" text NOT NULL,
	"stage" text NOT NULL,
	"failure_reason" text,
	"chunk_count" integer,
	"reused" boolean,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deadline_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "document_ingestion_runs_state" CHECK (
      ("document_ingestion_runs"."status" = 'processing' AND "document_ingestion_runs"."stage" IN ('chunking', 'embedding', 'storing') AND "document_ingestion_runs"."finished_at" IS NULL AND "document_ingestion_runs"."failure_reason" IS NULL AND "document_ingestion_runs"."chunk_count" IS NULL AND "document_ingestion_runs"."reused" IS NULL) OR
      ("document_ingestion_runs"."status" = 'ready' AND "document_ingestion_runs"."stage" = 'complete' AND "document_ingestion_runs"."finished_at" IS NOT NULL AND "document_ingestion_runs"."failure_reason" IS NULL AND "document_ingestion_runs"."chunk_count" IS NOT NULL AND "document_ingestion_runs"."chunk_count" > 0 AND "document_ingestion_runs"."reused" IS NOT NULL) OR
      ("document_ingestion_runs"."status" = 'failed' AND "document_ingestion_runs"."stage" IN ('chunking', 'embedding', 'storing') AND "document_ingestion_runs"."finished_at" IS NOT NULL AND "document_ingestion_runs"."failure_reason" IS NOT NULL AND "document_ingestion_runs"."failure_reason" IN ('processing_failed', 'interrupted') AND "document_ingestion_runs"."chunk_count" IS NULL AND "document_ingestion_runs"."reused" IS NULL)
    )
);
--> statement-breakpoint
-- Resolve the foreign key in the active schema, including isolated test schemas.
ALTER TABLE "document_ingestion_runs" ADD CONSTRAINT "document_ingestion_runs_document_version_id_document_versions_id_fk" FOREIGN KEY ("document_version_id") REFERENCES "document_versions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "document_ingestion_runs_version_started_idx" ON "document_ingestion_runs" USING btree ("document_version_id","started_at");
