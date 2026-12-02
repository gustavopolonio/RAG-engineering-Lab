# E03 — Retrieval Engine

**Phase** 1 · MVP

**Completion status** Planned

## Objective

Provide inspectable semantic retrieval independent of generation.

## Scope

Retriever contracts, query embeddings, cosine search, configurable limits, project and index filters, and independent retrieval inspection.

## Dependencies

[E02](epic-02-knowledge-base-ingestion.md).

## Tasks

- [ ] **E03-01** Define retriever contracts.
- [ ] **E03-02** Implement query embedding generation.
- [ ] **E03-03** Implement cosine similarity search.
- [ ] **E03-04** Implement configurable Top-K.
- [ ] **E03-05** Implement similarity threshold configuration.
- [ ] **E03-06** Return similarity scores and document metadata.
- [ ] **E03-07** Implement project and index filtering.
- [ ] **E03-08** Create an isolated retrieval testing endpoint.
- [ ] **E03-09** Create a retrieval inspection interface.
- [ ] **E03-10** Add deterministic retrieval tests.

## Acceptance criteria

- The retrieval endpoint and inspection interface can run semantic search independently of generation.
- Search honors Top-K, similarity threshold, project scope, and index scope, and returns similarity scores and document metadata.
- Deterministic tests exercise expected retrieval and filtering behavior.

## Expected deliverable

Users can execute semantic searches and inspect retrieved chunks independently of LLM generation.

[Back to the roadmap](../roadmap.md)
