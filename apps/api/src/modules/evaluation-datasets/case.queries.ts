import { and, asc, eq } from "drizzle-orm";
import type { QueryDatabase } from "../../db/client.ts";
import { evaluationTestCases } from "../../db/schema.ts";

export type EvaluationCaseInput = Pick<
  typeof evaluationTestCases.$inferSelect,
  "caseId" | "question" | "expectedOutcome" | "expectedAnswer"
>;

export function selectEvaluationTestCases(db: QueryDatabase, datasetVersionId: string) {
  return db
    .select()
    .from(evaluationTestCases)
    .where(eq(evaluationTestCases.datasetVersionId, datasetVersionId))
    .orderBy(asc(evaluationTestCases.position));
}

export async function findEvaluationTestCase(
  db: QueryDatabase,
  datasetVersionId: string,
  caseId: string,
) {
  const [testCase] = await db
    .select()
    .from(evaluationTestCases)
    .where(
      and(
        eq(evaluationTestCases.datasetVersionId, datasetVersionId),
        eq(evaluationTestCases.caseId, caseId),
      ),
    );
  return testCase;
}

export function insertEvaluationTestCases(
  db: QueryDatabase,
  datasetVersionId: string,
  cases: EvaluationCaseInput[],
) {
  const rows = cases.map(({ caseId, question, expectedOutcome, expectedAnswer }, position) => ({
    datasetVersionId,
    caseId,
    question,
    expectedOutcome,
    expectedAnswer,
    position,
  }));
  return db.insert(evaluationTestCases).values(rows);
}
