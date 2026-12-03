# E00 — Planning and Terminal RAG Proof of Concept

**Phase** 0 · Planning and proof of concept

**Completion status** Complete. The terminal pipeline, manual review, and findings are recorded.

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
- [x] **E00-11** Generate a grounded response.
- [x] **E00-12** Manually inspect retrieval and generation results.
- [x] **E00-13** Document findings and technical decisions.

The [terminal command](../setup.md#phase-0-requirements) produced 18 chunks from the six DemoShop documents. The [live embedding check](../setup.md#generate-embeddings) returned 18 vectors with 1,536 dimensions each and reported 1,313 input tokens. The [storage check](../setup.md#store-embeddings-in-pgvector) confirmed all 18 vectors, their chunk text, and their source ranges in PostgreSQL. A second run without an OpenAI key reused all rows and reported zero input tokens.

The [live similarity search](../setup.md#search-the-stored-corpus) ranked the refund timing passage in DOC-002 first for “How long until I get my money back?” A separate pgvector check verified exact ranking, tie order, Top-K, and exclusion of a matching vector from another index.

The [grounded prompt check](../setup.md#inspect-the-grounded-prompt) included all five retrieved passages, with DOC-002's refund timing passage labeled `S1`. The [live answer command](../setup.md#generate-a-grounded-answer) used `gpt-6-luna`.

### Sample retrieval checks

These questions identify expected evidence for later manual checks. Keep them outside the ingested corpus.

| Question | Expected answer | Evidence |
| --- | --- | --- |
| Can I pay a USD 60 order in installments? | A credit card order qualifies for up to three interest-free installments. | [DOC-001](../../../poc/knowledge-base/DOC-001_payment_policy.md) |
| When will DemoShop issue an approved refund? | Within seven business days after inspecting the item, to the original payment method. | [DOC-002](../../../poc/knowledge-base/DOC-002_return_refund_policy.md) |
| Which shipping option is free on a USD 75 order, and how long does it take? | Standard shipping is free and takes an estimated five to eight business days after dispatch. | [DOC-003](../../../poc/knowledge-base/DOC-003_shipping_policy.md) |
| Does the Adjustable Reading Lamp qualify for the limited electronics warranty? | Yes. It is a physical electronic product and the warranty lasts 12 months from delivery, subject to its coverage terms. | [DOC-004](../../../poc/knowledge-base/DOC-004_product_warranty.md), [DOC-005](../../../poc/knowledge-base/DOC-005_product_catalog.md) |
| Can you confirm that my order was canceled? | The corpus cannot confirm an individual order's status. DemoShop support handles cancellation requests. | [DOC-006](../../../poc/knowledge-base/DOC-006_faq.md) |

### Manual review findings

| Case | Observed result |
| --- | --- |
| USD 60 installments | The first retrieved passage supported three interest-free credit card installments. The answer cited DOC-001. |
| Refund timing | The relevant DOC-002 passage ranked first. The answer cited it for the seven-business-day window after inspection and the refund to the original payment method. |
| USD 75 shipping | The answer cited two DOC-003 passages for free standard shipping and the estimate of five to eight business days after dispatch. |
| Reading lamp warranty | The owner reported a correct answer. In a separate live run, the model cited DOC-004 for the 12-month term and returned `insufficient_evidence` on the lamp's eligibility. The retrieved DOC-005 chunk covered offsets 960–1107. The catalog's lamp classification appears in the chunk at offsets 640–1040, which was outside that run's top five. |
| Individual order cancellation | The answer returned `insufficient_evidence` and cited DOC-006 for the support process. |
| Unknown SKU `AD-202` | The owner reported that the answer silently substituted `AC-202`. The expected behavior is to report that `AD-202` is absent and identify `AC-202` as a possible match. |

Keep the terminal implementation as a reproducible baseline. Its fixed character windows, exact cosine search, and five ranked passages make it possible to inspect which evidence reached the model. The lamp case shows why retrieval review needs to check the actual passage as well as the document. The unknown SKU is a regression case for exact identifier handling when comparing semantic and keyword retrieval. These sample checks document behavior on the fixture corpus. A larger [evaluation dataset](epic-06-evaluation-engine.md) and [retrieval experiments](epic-08-advanced-ingestion-retrieval.md) will measure how changes affect it.

## Acceptance criteria

- The [PRD](../../product/prd.md), [architecture](../../architecture/overview.md), [domain entities](../../architecture/domain-model.md), and roadmap document scope and open decisions.
- A local terminal program loads the e-commerce sample documents, chunks the content, generates and stores embeddings, runs vector similarity search, builds a context prompt, and returns a grounded response.
- Retrieval and generation outputs are manually inspected and the findings and decisions are documented.

## Expected deliverable

A functional end-to-end RAG pipeline running locally without a frontend.

[Back to the roadmap](../roadmap.md)
