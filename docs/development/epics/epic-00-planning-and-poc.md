# E00 — Planning and Terminal RAG Proof of Concept

**Phase** 0 · Planning and proof of concept

**Completion status** Planning, ingestion, live embedding generation, pgvector storage, similarity search, and context prompt construction complete. Answer generation is implemented and awaiting a live check.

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
- [x] **E00-04** Create sample e-commerce knowledge documents.
- [x] **E00-05** Implement basic document loading.
- [x] **E00-06** Implement fixed-size chunking.
- [x] **E00-07** Generate embeddings using the OpenAI API.
- [x] **E00-08** Store embeddings in PostgreSQL with pgvector.
- [x] **E00-09** Implement basic vector similarity search.
- [x] **E00-10** Construct an LLM prompt using retrieved context.
- [ ] **E00-11** Generate a grounded response.
- [ ] **E00-12** Manually inspect retrieval and generation results.
- [ ] **E00-13** Document findings and technical decisions.

The [terminal command](../setup.md#phase-0-requirements) produced 18 chunks from the six DemoShop documents. The [live embedding check](../setup.md#generate-embeddings) returned 18 vectors with 1,536 dimensions each and reported 1,313 input tokens. The [storage check](../setup.md#store-embeddings-in-pgvector) confirmed all 18 vectors, their chunk text, and their source ranges in PostgreSQL. A second run without an OpenAI key reused all rows and reported zero input tokens.

The [live similarity search](../setup.md#search-the-stored-corpus) ranked the refund timing passage in DOC-002 first for “How long until I get my money back?” A separate pgvector check verified exact ranking, tie order, Top-K, and exclusion of a matching vector from another index.

The [grounded prompt check](../setup.md#inspect-the-grounded-prompt) included all five retrieved passages, with DOC-002's refund timing passage labeled `S1`. The [answer command](../setup.md#generate-a-grounded-answer) has been implemented and checked with simulated OpenAI responses. The live attempt reached the Responses API and found that the project key still needs `api.responses.write`. Complete **E00-11** by verifying a cited answer and an insufficient-evidence result with the live API.

### Sample retrieval checks

These questions identify expected evidence for later manual checks. Keep them outside the ingested corpus.

| Question | Expected answer | Evidence |
| --- | --- | --- |
| Can I pay a USD 60 order in installments? | A credit card order qualifies for up to three interest-free installments. | [DOC-001](../../../poc/knowledge-base/DOC-001_payment_policy.md) |
| When will DemoShop issue an approved refund? | Within seven business days after inspecting the item, to the original payment method. | [DOC-002](../../../poc/knowledge-base/DOC-002_return_refund_policy.md) |
| Which shipping option is free on a USD 75 order, and how long does it take? | Standard shipping is free and takes an estimated five to eight business days after dispatch. | [DOC-003](../../../poc/knowledge-base/DOC-003_shipping_policy.md) |
| Does the Adjustable Reading Lamp qualify for the limited electronics warranty? | Yes. It is a physical electronic product and the warranty lasts 12 months from delivery, subject to its coverage terms. | [DOC-004](../../../poc/knowledge-base/DOC-004_product_warranty.md), [DOC-005](../../../poc/knowledge-base/DOC-005_product_catalog.md) |
| Can you confirm that my order was canceled? | The corpus cannot confirm an individual order's status. DemoShop support handles cancellation requests. | [DOC-006](../../../poc/knowledge-base/DOC-006_faq.md) |

## Acceptance criteria

- The [PRD](../../product/prd.md), [architecture](../../architecture/overview.md), [domain entities](../../architecture/domain-model.md), and roadmap document scope and open decisions.
- A local terminal program loads the e-commerce sample documents, chunks the content, generates and stores embeddings, runs vector similarity search, builds a context prompt, and returns a grounded response.
- Retrieval and generation outputs are manually inspected and the findings and decisions are documented.

## Expected deliverable

A functional end-to-end RAG pipeline running locally without a frontend.

[Back to the roadmap](../roadmap.md)
