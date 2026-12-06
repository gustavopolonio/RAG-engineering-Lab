ALTER TABLE "document_versions" ADD COLUMN "content_hash" text NOT NULL;
--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "upload_content_hash" text NOT NULL;
--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_knowledge_base_upload_hash_unique" UNIQUE("knowledge_base_id","upload_content_hash");
