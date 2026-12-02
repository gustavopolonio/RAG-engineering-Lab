# Product requirements

## Problem and target user

Developers need to build, configure, test, evaluate, compare, and optimize RAG pipelines and understand why they behave differently. RAG Engineering Lab will provide a domain-agnostic experimentation environment with inspectable execution and reproducible comparisons. E-commerce provides the initial sample corpus and evaluation dataset.

## MVP capabilities

| Area | Requirement |
| --- | --- |
| Project management | Create, list, update, and delete projects. |
| Knowledge bases | Manage knowledge sources. Upload TXT and Markdown, process and index documents, and inspect ingestion status, source content, chunks, and metadata. PDF support is gated on a stable initial ingestion flow. |
| Pipeline builder | Create, configure, duplicate, and version pipelines through a form. Expose supported ingestion, chunking, embedding, retrieval, prompt, and generation settings. |
| Retrieval and playground | Inspect semantic retrieval independently and run individual grounded queries with source citations and visibility into retrieval, context, generation, and execution telemetry. |
| Evaluation | Manage versioned datasets and test cases with expected outcomes and relevant sources. Run automated evaluations using configurable scorers. |
| Experiments | Compare pipeline versions on a common dataset version, investigate individual results and failures, inspect quality, latency, and cost trade-offs, and export results as JSON or CSV. |

The MVP is complete when users can create a knowledge base, configure at least two pipelines, test them, run evaluations, and compare the results. The [roadmap](../development/roadmap.md) links to the individual epic acceptance criteria.

## MVP non-goals

Keep visual drag-and-drop pipeline editing, microservices, multiple LLM providers, Graph RAG, agentic RAG, multi-agent orchestration, LangChain.js, LangSmith, real-time collaboration, billing and subscriptions, a public pipeline-template marketplace, and complex cloud infrastructure outside the MVP. A concrete requirement to change scope needs owner approval. The [roadmap](../development/roadmap.md) identifies the specified future work and optional extensions.

## Open product questions

- Should conditional PDF support be required for MVP sign-off once TXT and Markdown ingestion is stable, or can it ship after the MVP? The bootstrap lists it in the ingestion epic and leaves the stability criteria undefined. [Ingestion epic](../development/epics/epic-02-knowledge-base-ingestion.md)
- What upload sizes, workspace scale, supported document characteristics, and performance expectations should the MVP target? Limits and targets are unspecified.
- What should pipeline duplication retain besides settings, and what is the minimum useful visibility into retrieval decisions in the MVP? Both capabilities appear in the initial UI scope, while the bootstrap leaves their behavior unspecified.
- What does project or document deletion mean for retained experiment evidence and exported results? [Data versioning and lifecycle decision](../architecture/decisions/0002-versioning-and-data-lifecycle.md)
- Which named evaluation metrics are required for MVP sign-off, and how should the undefined scoring and reporting details work? [Evaluation decision](../architecture/decisions/0003-evaluation-and-reporting.md)

See the [user flows](user-flows.md) for screen responsibilities and the [security decision](../architecture/decisions/0004-runtime-security-and-deployment.md) for the external access gate.
