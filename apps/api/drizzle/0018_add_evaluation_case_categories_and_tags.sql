ALTER TABLE "evaluation_test_cases" ADD COLUMN "category" text;
--> statement-breakpoint
ALTER TABLE "evaluation_test_cases" ADD COLUMN "tags" text[] DEFAULT ARRAY[]::text[] NOT NULL;
