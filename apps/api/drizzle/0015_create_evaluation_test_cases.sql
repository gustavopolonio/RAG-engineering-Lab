CREATE TABLE "evaluation_test_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dataset_version_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"question" text NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "evaluation_test_cases_dataset_version_id_case_id_unique" UNIQUE("dataset_version_id","case_id"),
	CONSTRAINT "evaluation_test_cases_dataset_version_id_position_unique" UNIQUE("dataset_version_id","position"),
	CONSTRAINT "evaluation_test_cases_nonnegative_position" CHECK ("evaluation_test_cases"."position" >= 0)
);
--> statement-breakpoint
ALTER TABLE "evaluation_test_cases" ADD CONSTRAINT "evaluation_test_cases_dataset_version_fk" FOREIGN KEY ("dataset_version_id") REFERENCES "evaluation_dataset_versions"("id") ON DELETE cascade ON UPDATE no action;
