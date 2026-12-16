ALTER TABLE "evaluation_test_cases" ADD COLUMN "expected_outcome" text;
--> statement-breakpoint
ALTER TABLE "evaluation_test_cases" ADD COLUMN "expected_answer" text;
--> statement-breakpoint
ALTER TABLE "evaluation_test_cases" ADD CONSTRAINT "evaluation_test_cases_expected_outcome" CHECK ("evaluation_test_cases"."expected_outcome" IN ('answered', 'insufficient_evidence'));
