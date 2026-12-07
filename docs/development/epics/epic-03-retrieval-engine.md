# E03 — Retrieval Engine

**Phase** 1 · MVP

**Completion status** Complete. The retrieval workspace can publish and search project-scoped indexes. PostgreSQL integration tests verify deterministic search results through the HTTP API.

## Objective

Provide inspectable semantic retrieval independent of generation.

## Scope

Retriever contracts, query embeddings, cosine search, configurable limits, project and index filters, and independent retrieval inspection.

## Dependencies

[E02](epic-02-knowledge-base-ingestion.md).

## Tasks

- [x] **E03-01** Define retriever contracts.
- [x] **E03-02** Implement query embedding generation.
- [x] **E03-03** Implement cosine similarity search.
- [x] **E03-04** Implement configurable Top-K.
- [x] **E03-05** Implement similarity threshold configuration.
- [x] **E03-06** Return similarity scores and document metadata.
- [x] **E03-07** Implement project and index filtering.
- [x] **E03-08** Create an isolated retrieval testing endpoint.
- [x] **E03-09** Create a retrieval inspection interface.
- [x] **E03-10** Add deterministic retrieval tests.

E03-01 defines the typed search request, ranked result, and source provenance independently of OpenAI, PostgreSQL, and HTTP. [Retrieval contract](../../architecture/rag-pipeline.md#initial-query)

E03-02 uses the same OpenAI request and response validation code as document ingestion. Mocked transport tests verified settings, input limits, token usage, malformed responses, and provider failure handling. [Query embedding](../../architecture/rag-pipeline.md#initial-query)

E03-03 adds exact cosine ranking for a supplied set of eligible chunks. A PostgreSQL integration test verified scores and ordering for known vectors, tie-breaking, candidate filtering, and exclusion of deleted versions and incompatible models. [Ranking integration test](../../apps/api/src/modules/retrieval/retrieval.integration.ts)

E03-04 accepts a per-search `topK`. Tests verified the SQL limit, tie-breaking at the cutoff, fewer matches when the corpus is smaller than the limit, and rejection of invalid limits. [Ranking integration test](../../apps/api/src/modules/retrieval/retrieval.integration.ts)

E03-05 accepts an optional inclusive minimum similarity and filters in SQL before limiting the results. PostgreSQL tests verified equality at the threshold, zero as a valid cutoff, an empty result when all candidates fall below it, and rejection of invalid thresholds. [Ranking integration test](../../apps/api/src/modules/retrieval/retrieval.integration.ts)

E03-06 returns the full `RetrievedChunk` contract for each match. The PostgreSQL test verified filenames and version IDs across two sources, plus the stored chunk text and its byte and token offsets. [Ranking integration test](../../apps/api/src/modules/retrieval/retrieval.integration.ts)

E03-07 adds backend publication and retrieval for a version tied to one knowledge base. PostgreSQL tests verified equivalent index reuse, alternative chunk sets, project and knowledge base boundaries, and invalidation during a query. HTTP and UI access are tracked in E03-08 and E03-09. E05-03 covers index versioning in pipeline configuration and replay. [Index integration tests](../../apps/api/src/modules/retrieval/index.integration.ts)

E03-08 exposes index publication and standalone search over HTTP. Integration tests verified publication and reuse, default and custom limits, scored chunk responses, and boundary errors with mocked query embeddings. [Retrieval testing API](../setup.md#retrieval-testing-api)

E03-09 adds a retrieval tester to the knowledge base workspace. Desktop and mobile Chrome checks with mocked embeddings verified run selection, publishing and switching indexes, preserved search inputs, ranked results, empty results, and removal of displayed matches after source deletion. [Web app guide](../setup.md#web-app)

E03-10 exercises the standalone HTTP search with known vectors supplied during ingestion and query embedding. The PostgreSQL test verifies ordered scores, the inclusive threshold, Top-K, empty results, and exclusion of a higher-scoring chunk from an alternate run of the same document. [Deterministic search integration test](../../apps/api/src/modules/retrieval/index.integration.ts)

## Acceptance criteria

- The retrieval endpoint and inspection interface can run semantic search independently of generation.
- Search honors Top-K, similarity threshold, project scope, and index scope, and returns similarity scores and document metadata.
- Deterministic tests exercise expected retrieval and filtering behavior.

## Expected deliverable

Users can execute semantic searches and inspect retrieved chunks independently of LLM generation.

[Back to the roadmap](../roadmap.md)
