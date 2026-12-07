import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDatabaseTestServer } from "../../../test/database-server.ts";
import { embeddingSettings } from "../../ai/embeddings.ts";
import {
  documentChunks,
  documents,
  documentVersions,
  knowledgeBases,
  projects,
} from "../../db/schema.ts";
import { rankStoredChunks } from "./queries.ts";

function vector(first: number, second: number) {
  const values = Array<number>(embeddingSettings.dimensions).fill(0);
  values[0] = first;
  values[1] = second;
  return values;
}

describe("pgvector cosine ranking", () => {
  let database: Awaited<ReturnType<typeof startDatabaseTestServer>>;

  beforeAll(async () => {
    database = await startDatabaseTestServer();
  });

  afterAll(async () => {
    await database?.close();
  });

  async function createDocumentVersion(
    knowledgeBaseId: string,
    filename: string,
    deletedAt?: Date,
  ) {
    const { db } = database;
    const [document] = await db.insert(documents).values({ knowledgeBaseId }).returning();
    const [version] = await db
      .insert(documentVersions)
      .values({
        documentId: document.id,
        version: 1,
        filename,
        mediaType: "text/plain",
        sizeBytes: 10,
        storageKey: randomUUID(),
        contentHash: "test-hash",
        deletedAt,
      })
      .returning();
    return version.id;
  }

  it("ranks eligible chunks and returns metadata from the matching source versions", async () => {
    const { db } = database;
    const [project] = await db.insert(projects).values({ name: "Retrieval" }).returning();
    const [knowledgeBase] = await db
      .insert(knowledgeBases)
      .values({ projectId: project.id, name: "Policies" })
      .returning();
    const versionId = await createDocumentVersion(knowledgeBase.id, "policy.txt");
    const secondVersionId = await createDocumentVersion(knowledgeBase.id, "returns.txt");
    const deletedId = await createDocumentVersion(knowledgeBase.id, "deleted.txt", new Date());
    const excludedId = await createDocumentVersion(knowledgeBase.id, "excluded.txt");
    const testChunks = [
      { id: randomUUID(), embedding: vector(-1, 0) },
      { id: randomUUID(), embedding: vector(0, 1) },
      { id: randomUUID(), embedding: vector(2, 0) },
      {
        id: randomUUID(),
        embedding: vector(3, 4),
        documentVersionId: secondVersionId,
        content: "é",
        startByte: 8,
        endByte: 10,
        startToken: 7,
        endToken: 8,
      },
      { id: randomUUID(), embedding: vector(1, 0) },
      { id: randomUUID(), embedding: vector(1, 0), documentVersionId: deletedId },
      { id: randomUUID(), embedding: vector(1, 0), documentVersionId: excludedId },
      { id: randomUUID(), embedding: vector(1, 0), embeddingModel: "other-model" },
    ];
    await db.insert(documentChunks).values(
      testChunks.map((chunk, position) => ({
        documentVersionId: versionId,
        processingVersion: "test-v1",
        embeddingModel: embeddingSettings.model,
        sizeTokens: 1,
        overlapTokens: 0,
        position,
        content: "a",
        startByte: position,
        endByte: position + 1,
        startToken: position,
        endToken: position + 1,
        tokenCount: 1,
        ...chunk,
      })),
    );

    const query = { model: embeddingSettings.model, embedding: vector(1, 0) };
    const candidateScope = inArray(documentChunks.documentVersionId, [
      versionId,
      secondVersionId,
      deletedId,
    ]);
    const matches = await rankStoredChunks(db, query, candidateScope, 10);
    const tiedIds = [testChunks[2].id, testChunks[4].id].sort();
    expect(matches.map(({ chunkId, similarity }) => ({ chunkId, similarity }))).toEqual([
      { chunkId: tiedIds[0], similarity: 1 },
      { chunkId: tiedIds[1], similarity: 1 },
      { chunkId: testChunks[3].id, similarity: expect.closeTo(0.6, 8) },
      { chunkId: testChunks[1].id, similarity: 0 },
      { chunkId: testChunks[0].id, similarity: -1 },
    ]);
    expect(matches[0]).toMatchObject({ documentVersionId: versionId, filename: "policy.txt" });
    expect(matches[2]).toEqual({
      chunkId: testChunks[3].id,
      documentVersionId: secondVersionId,
      filename: "returns.txt",
      content: "é",
      position: 3,
      tokenCount: 1,
      startByte: 8,
      endByte: 10,
      startToken: 7,
      endToken: 8,
      similarity: expect.closeTo(0.6, 8),
    });
    await expect(rankStoredChunks(db, query, candidateScope, 1)).resolves.toEqual(
      matches.slice(0, 1),
    );
    await expect(rankStoredChunks(db, query, candidateScope, 10, 0)).resolves.toEqual(
      matches.slice(0, 4),
    );
    await expect(
      rankStoredChunks(db, query, candidateScope, 10, matches[2].similarity),
    ).resolves.toEqual(matches.slice(0, 3));
    await expect(rankStoredChunks(db, query, candidateScope, 1, 1)).resolves.toEqual(
      matches.slice(0, 1),
    );
    await expect(
      rankStoredChunks(db, query, eq(documentChunks.id, testChunks[0].id), 5, 0),
    ).resolves.toEqual([]);
    await expect(rankStoredChunks(db, query, inArray(documentChunks.id, []), 5)).resolves.toEqual(
      [],
    );
  });

  it("rejects Top-K values that are not positive safe integers", () => {
    const query = { model: embeddingSettings.model, embedding: vector(1, 0) };
    const candidateScope = inArray(documentChunks.id, []);
    for (const topK of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => rankStoredChunks(database.db, query, candidateScope, topK)).toThrow(RangeError);
    }
  });

  it("rejects thresholds outside the finite cosine similarity range", () => {
    const query = { model: embeddingSettings.model, embedding: vector(1, 0) };
    const candidateScope = inArray(documentChunks.id, []);
    for (const minSimilarity of [-1.1, 1.1, NaN, Infinity]) {
      expect(() => rankStoredChunks(database.db, query, candidateScope, 5, minSimilarity)).toThrow(
        RangeError,
      );
    }
  });
});
