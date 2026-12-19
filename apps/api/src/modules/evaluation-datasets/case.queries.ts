import { and, asc, eq, getTableColumns, inArray, isNull, sql } from "drizzle-orm";
import type { QueryDatabase } from "../../db/client.ts";
import {
  documents,
  documentVersions,
  evaluationTestCases,
  evaluationTestCaseSources,
  knowledgeBases,
} from "../../db/schema.ts";

export type EvaluationCaseInput = Pick<
  typeof evaluationTestCases.$inferSelect,
  | "caseId"
  | "question"
  | "expectedOutcome"
  | "expectedAnswer"
  | "category"
  | "tags"
  | "scoringConfig"
  | "safetyConstraint"
> & { expectedRelevantSourceIds: string[] | null };

const { relevantSourcesLabeled, ...caseColumns } = getTableColumns(evaluationTestCases);
const caseFields = {
  ...caseColumns,
  expectedRelevantSourceIds: sql<string[] | null>`case when ${relevantSourcesLabeled}
    then array(
      select ${evaluationTestCaseSources.documentVersionId}
      from ${evaluationTestCaseSources}
      where ${evaluationTestCaseSources.testCaseId} = ${evaluationTestCases.id}
      order by ${evaluationTestCaseSources.documentVersionId}
    ) end`,
};

export function selectEvaluationTestCases(
  db: QueryDatabase,
  datasetVersionId: string,
  limit?: number,
) {
  const query = db
    .select(caseFields)
    .from(evaluationTestCases)
    .where(eq(evaluationTestCases.datasetVersionId, datasetVersionId))
    .orderBy(asc(evaluationTestCases.position));
  return limit === undefined ? query : query.limit(limit);
}

export async function findEvaluationTestCase(
  db: QueryDatabase,
  datasetVersionId: string,
  caseId: string,
) {
  const [testCase] = await db
    .select(caseFields)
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
  const rows = cases.map(
    (
      {
        caseId,
        question,
        expectedOutcome,
        expectedAnswer,
        expectedRelevantSourceIds,
        category,
        tags,
        scoringConfig,
        safetyConstraint,
      },
      position,
    ) => ({
      datasetVersionId,
      caseId,
      question,
      expectedOutcome,
      expectedAnswer,
      category,
      tags,
      scoringConfig,
      safetyConstraint,
      position,
      relevantSourcesLabeled: expectedRelevantSourceIds !== null,
    }),
  );
  return db
    .insert(evaluationTestCases)
    .values(rows)
    .returning({ id: evaluationTestCases.id, caseId: evaluationTestCases.caseId });
}

export function selectAvailableEvaluationSources(
  db: QueryDatabase,
  projectId: string,
  documentVersionIds: string[],
) {
  return db
    .select({ id: documentVersions.id, knowledgeBaseId: knowledgeBases.id })
    .from(documentVersions)
    .innerJoin(documents, eq(documents.id, documentVersions.documentId))
    .innerJoin(knowledgeBases, eq(knowledgeBases.id, documents.knowledgeBaseId))
    .where(
      and(
        eq(knowledgeBases.projectId, projectId),
        inArray(documentVersions.id, documentVersionIds),
        isNull(documentVersions.deletedAt),
      ),
    );
}

export function insertEvaluationTestCaseSources(
  db: QueryDatabase,
  sources: (typeof evaluationTestCaseSources.$inferInsert)[],
) {
  return db.insert(evaluationTestCaseSources).values(sources);
}
