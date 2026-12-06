CREATE TABLE "document_chunks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_version_id" uuid NOT NULL,
	"processing_version" text NOT NULL,
	"embedding_model" text NOT NULL,
	"size_tokens" bigint NOT NULL,
	"overlap_tokens" bigint NOT NULL,
	"position" integer NOT NULL,
	"content" text NOT NULL,
	"start_byte" integer NOT NULL,
	"end_byte" integer NOT NULL,
	"start_token" integer NOT NULL,
	"end_token" integer NOT NULL,
	"token_count" integer NOT NULL,
	"embedding" vector(1536) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_chunks_settings_position_unique" UNIQUE("document_version_id","processing_version","embedding_model","size_tokens","overlap_tokens","position"),
	CONSTRAINT "document_chunks_valid_settings" CHECK ("document_chunks"."size_tokens" > "document_chunks"."overlap_tokens" AND "document_chunks"."overlap_tokens" >= 0),
	CONSTRAINT "document_chunks_valid_ranges" CHECK ("document_chunks"."position" >= 0 AND "document_chunks"."start_byte" >= 0 AND "document_chunks"."end_byte" > "document_chunks"."start_byte" AND "document_chunks"."start_token" >= 0 AND "document_chunks"."end_token" > "document_chunks"."start_token" AND "document_chunks"."token_count" > 0 AND "document_chunks"."token_count" <= "document_chunks"."size_tokens")
);
--> statement-breakpoint
-- Resolve the foreign key in the active schema, including isolated test schemas.
ALTER TABLE "document_chunks" ADD CONSTRAINT "document_chunks_document_version_id_document_versions_id_fk" FOREIGN KEY ("document_version_id") REFERENCES "document_versions"("id") ON DELETE cascade ON UPDATE no action;
