CREATE TABLE "index_version_members" (
	"index_version_id" uuid NOT NULL,
	"ingestion_run_id" uuid NOT NULL,
	CONSTRAINT "index_version_members_index_version_id_ingestion_run_id_pk" PRIMARY KEY("index_version_id","ingestion_run_id")
);
--> statement-breakpoint
CREATE TABLE "index_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"knowledge_base_id" uuid NOT NULL,
	"embedding_model" text NOT NULL,
	"dimensions" integer NOT NULL,
	"fingerprint" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "index_versions_knowledge_base_id_fingerprint_unique" UNIQUE("knowledge_base_id","fingerprint"),
	CONSTRAINT "index_versions_positive_dimensions" CHECK ("index_versions"."dimensions" > 0)
);
--> statement-breakpoint
ALTER TABLE "index_version_members" ADD CONSTRAINT "index_version_members_index_version_id_index_versions_id_fk" FOREIGN KEY ("index_version_id") REFERENCES "index_versions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "index_version_members" ADD CONSTRAINT "index_version_members_ingestion_run_id_document_ingestion_runs_id_fk" FOREIGN KEY ("ingestion_run_id") REFERENCES "document_ingestion_runs"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "index_versions" ADD CONSTRAINT "index_versions_knowledge_base_id_knowledge_bases_id_fk" FOREIGN KEY ("knowledge_base_id") REFERENCES "knowledge_bases"("id") ON DELETE cascade ON UPDATE no action;
