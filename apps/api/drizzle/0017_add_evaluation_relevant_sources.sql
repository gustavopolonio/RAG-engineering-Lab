CREATE TABLE "evaluation_test_case_sources" (
	"test_case_id" uuid NOT NULL,
	"document_version_id" uuid NOT NULL,
	CONSTRAINT "evaluation_test_case_sources_pk" PRIMARY KEY("test_case_id","document_version_id")
);
--> statement-breakpoint
ALTER TABLE "evaluation_test_cases" ADD COLUMN "relevant_sources_labeled" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "evaluation_test_case_sources" ADD CONSTRAINT "evaluation_test_case_sources_case_fk" FOREIGN KEY ("test_case_id") REFERENCES "evaluation_test_cases"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "evaluation_test_case_sources" ADD CONSTRAINT "evaluation_test_case_sources_document_version_fk" FOREIGN KEY ("document_version_id") REFERENCES "document_versions"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "evaluation_test_case_sources_document_version_idx" ON "evaluation_test_case_sources" USING btree ("document_version_id");
