import { and, eq, inArray, sql } from "drizzle-orm";
import type { QueryDatabase } from "../../db/client.ts";
import { evaluationResultReviews, evaluationResults } from "../../db/schema.ts";

type Review = typeof evaluationResultReviews.$inferSelect;
export type Reviews = Partial<
  Record<Review["metric"], Pick<Review, "verdict" | "reason" | "updatedAt">>
>;

export async function findResultForReview(db: QueryDatabase, runId: string, resultId: string) {
  const [result] = await db
    .select({ status: evaluationResults.status, metrics: evaluationResults.metrics })
    .from(evaluationResults)
    .where(and(eq(evaluationResults.evaluationRunId, runId), eq(evaluationResults.id, resultId)));
  return result;
}

export async function upsertReview(
  db: QueryDatabase,
  review: typeof evaluationResultReviews.$inferInsert,
) {
  const { verdict, reason } = review;
  const [saved] = await db
    .insert(evaluationResultReviews)
    .values(review)
    .onConflictDoUpdate({
      target: [evaluationResultReviews.evaluationResultId, evaluationResultReviews.metric],
      set: { verdict, reason, updatedAt: sql`clock_timestamp()` },
      setWhere: sql`${evaluationResultReviews.verdict} <> ${verdict} OR ${evaluationResultReviews.reason} <> ${reason}`,
    })
    .returning();
  if (saved) return saved;
  const [existing] = await db
    .select()
    .from(evaluationResultReviews)
    .where(
      and(
        eq(evaluationResultReviews.evaluationResultId, review.evaluationResultId),
        eq(evaluationResultReviews.metric, review.metric),
      ),
    );
  return existing;
}

export async function attachReviews<T extends { id: string }>(db: QueryDatabase, results: T[]) {
  const rows = await db
    .select()
    .from(evaluationResultReviews)
    .where(
      inArray(
        evaluationResultReviews.evaluationResultId,
        results.map(({ id }) => id),
      ),
    );
  const byResult = new Map<string, Reviews>();
  for (const { evaluationResultId, metric, ...review } of rows) {
    const reviews = byResult.get(evaluationResultId) ?? {};
    reviews[metric] = review;
    byResult.set(evaluationResultId, reviews);
  }
  return results.map((result) => ({ ...result, reviews: byResult.get(result.id) ?? {} }));
}

export function deleteRunReviews(db: QueryDatabase, runIds: string[]) {
  const results = db
    .select({ id: evaluationResults.id })
    .from(evaluationResults)
    .where(inArray(evaluationResults.evaluationRunId, runIds));
  return db
    .delete(evaluationResultReviews)
    .where(inArray(evaluationResultReviews.evaluationResultId, results));
}
