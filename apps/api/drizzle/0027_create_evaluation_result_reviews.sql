CREATE TABLE "evaluation_result_reviews" (
	"evaluation_result_id" uuid NOT NULL,
	"metric" text NOT NULL,
	"verdict" text NOT NULL,
	"reason" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evaluation_result_reviews_evaluation_result_id_metric_pk" PRIMARY KEY("evaluation_result_id","metric"),
	CONSTRAINT "evaluation_review_metric" CHECK ("evaluation_result_reviews"."metric" IN ('accuracy', 'faithfulness', 'safety')),
	CONSTRAINT "evaluation_review_verdict" CHECK ("evaluation_result_reviews"."verdict" IN ('pass', 'fail')),
	CONSTRAINT "evaluation_review_reason" CHECK (length(trim("evaluation_result_reviews"."reason")) > 0)
);
--> statement-breakpoint
ALTER TABLE "evaluation_result_reviews" ADD CONSTRAINT "evaluation_result_reviews_evaluation_result_id_evaluation_results_id_fk" FOREIGN KEY ("evaluation_result_id") REFERENCES "evaluation_results"("id") ON DELETE cascade ON UPDATE no action;
