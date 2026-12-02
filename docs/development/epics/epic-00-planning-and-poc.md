# E00 — Planning and Terminal RAG Proof of Concept

**Phase** 0 · Planning and proof of concept

**Completion status** Planning documents prepared and architecture decisions recorded. Proof-of-concept implementation pending.

## Objective

Validate the manual RAG path end to end from a local TypeScript terminal program before building the application.

## Scope

Planning documentation, sample e-commerce knowledge documents, and an inspectable terminal run. The [foundation decision](../../architecture/decisions/0001-application-and-poc-boundaries.md) defines the approved proof-of-concept boundaries.

## Dependencies

Owner approval of the planning foundation before implementation. See [Phase 0 prerequisites](../setup.md#phase-0-requirements) for the required toolchain and services.

## Tasks

- [x] **E00-01** Create initial product requirements documentation.
- [x] **E00-02** Define MVP scope and non-goals.
- [x] **E00-03** Define initial architecture and domain entities.
- [ ] **E00-04** Create sample e-commerce knowledge documents.
- [ ] **E00-05** Implement basic document loading.
- [ ] **E00-06** Implement fixed-size chunking.
- [ ] **E00-07** Generate embeddings using the OpenAI API.
- [ ] **E00-08** Store embeddings in PostgreSQL with pgvector.
- [ ] **E00-09** Implement basic vector similarity search.
- [ ] **E00-10** Construct an LLM prompt using retrieved context.
- [ ] **E00-11** Generate a grounded response.
- [ ] **E00-12** Manually inspect retrieval and generation results.
- [ ] **E00-13** Document findings and technical decisions.

After approval, start with **E00-04**. Prepare payment, shipping, and return sample documents and confirm that their policy statements are distinct enough to identify the expected evidence in later retrieval checks. Then work through loading, chunking, embeddings, storage and search, contextual generation, and manual inspection in task order.

## Acceptance criteria

- The [PRD](../../product/prd.md), [architecture](../../architecture/overview.md), [domain entities](../../architecture/domain-model.md), and roadmap document scope and open decisions.
- A local terminal program loads the e-commerce sample documents, chunks the content, generates and stores embeddings, runs vector similarity search, builds a context prompt, and returns a grounded response.
- Retrieval and generation outputs are manually inspected and the findings and decisions are documented.

## Expected deliverable

A functional end-to-end RAG pipeline running locally without a frontend.

[Back to the roadmap](../roadmap.md)
