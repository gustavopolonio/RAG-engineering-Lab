ALTER TABLE "documents" ALTER COLUMN "upload_content_hash" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "document_versions" ADD COLUMN "deleted_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "document_versions" ADD COLUMN "storage_cleaned_at" timestamp with time zone;
