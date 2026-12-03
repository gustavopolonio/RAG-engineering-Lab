# Development roadmap

The four initial architecture decisions are accepted. Application implementation begins with Phase 0 when the owner authorizes it. Dependencies below describe the proposed execution order. Each epic owns its task IDs, acceptance criteria, deliverables, and completion status.

| Phase | Epic | Prerequisites | Status |
| --- | --- | --- | --- |
| 0 · Planning and proof of concept | [E00 · Planning and terminal RAG proof of concept](epics/epic-00-planning-and-poc.md) | Owner approval before application implementation | Answer generation implemented, live verification pending |
| 1 · MVP | [E01 · Project Foundation](epics/epic-01-project-foundation.md) | E00 | Planned |
| 1 · MVP | [E02 · Knowledge Base and Data Ingestion](epics/epic-02-knowledge-base-ingestion.md) | E01 | Planned |
| 1 · MVP | [E03 · Retrieval Engine](epics/epic-03-retrieval-engine.md) | E02 | Planned |
| 1 · MVP | [E04 · Generation Engine](epics/epic-04-generation-engine.md) | E03 | Planned |
| 1 · MVP | [E05 · Pipeline Configuration and Playground](epics/epic-05-pipeline-configuration-playground.md) | E02–E04 | Planned |
| 1 · MVP | [E06 · Evaluation Engine](epics/epic-06-evaluation-engine.md) | E05 | Planned |
| 1 · MVP | [E07 · Experiments and Comparison](epics/epic-07-experiments-comparison.md) | E05–E06 | Planned |
| 2 · Advanced RAG | [E08 · Advanced Ingestion and Retrieval Strategies](epics/epic-08-advanced-ingestion-retrieval.md) | E02–E07 | Planned |
| 2 · Advanced RAG | [E09 · Agentic and Multi-Source RAG](epics/epic-09-agentic-multi-source-rag.md) | E05–E07, E08 where strategies are reused | Planned |
| 3 · Framework integration and production readiness | [E10 · LangChain.js and LangSmith Integration](epics/epic-10-langchain-langsmith.md) | Custom RAG and evaluation from Phases 1–2 | Planned |
| 3 · Framework integration and production readiness | [E11 · Production Readiness](epics/epic-11-production-readiness.md) | MVP, E10 for observability comparison | Planned |

## Scope and gates

- **Phase 0** validates the baseline end to end in a local terminal before the application foundation.
- **Phase 1** delivers a [local MVP](../product/prd.md#mvp-capabilities) with all named [evaluation metrics](../evaluation/metrics.md) and bounded, request-scoped ingestion and evaluation. PDF support is gated on stable initial ingestion.
- **Phase 2** adds configurable advanced strategies. Grounding validation is in the future query design with [proposed placement in E08](epics/epic-08-advanced-ingestion-retrieval.md). Graph RAG is an optional extension if use cases justify it.
- **Phase 3** keeps both custom and LangChain-backed pipelines available for comparison and adds production capabilities. The [external-access gate](../architecture/decisions/0004-runtime-security-and-deployment.md) applies whenever external users or their private data are in scope.

Update epic task checklists after verifying acceptance criteria. Update this overview when an epic changes status or delivery order changes. Surface scope or architectural changes for owner review in the relevant [decision record](../architecture/decisions/README.md).
