CREATE TABLE "evaluation_dataset_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dataset_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evaluation_dataset_versions_dataset_id_version_unique" UNIQUE("dataset_id","version"),
	CONSTRAINT "evaluation_dataset_versions_positive_version" CHECK ("evaluation_dataset_versions"."version" > 0)
);
--> statement-breakpoint
ALTER TABLE "evaluation_dataset_versions" ADD CONSTRAINT "evaluation_dataset_versions_dataset_fk" FOREIGN KEY ("dataset_id") REFERENCES "evaluation_datasets"("id") ON DELETE cascade ON UPDATE no action;
