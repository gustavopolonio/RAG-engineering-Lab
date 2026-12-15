# E05 — Pipeline Configuration and Playground

**Phase** 1 · MVP

**Completion status** Complete. The builder supports configuration, versioning, and duplication. The Playground runs published versions and displays the saved retrieval trace, context, answers, citations, and run metrics.

## Objective

Let developers configure, version, execute, and inspect multiple RAG pipelines.

## Scope

Pipeline and index versioning, configurable orchestration, persisted stage details, a form-based builder, and an interactive playground.

## Dependencies

[E02](epic-02-knowledge-base-ingestion.md), [E03](epic-03-retrieval-engine.md), [E04](epic-04-generation-engine.md).

## Tasks

- [x] **E05-01** Implement pipeline management.
- [x] **E05-02** Implement pipeline versioning.
- [x] **E05-03** Implement index versioning.
- [x] **E05-04** Support embedding model configuration.
- [x] **E05-05** Support generation model configuration.
- [x] **E05-06** Support chunking configuration.
- [x] **E05-07** Support retrieval configuration.
- [x] **E05-08** Support prompt configuration.
- [x] **E05-09** Implement pipeline orchestration.
- [x] **E05-10** Persist pipeline runs.
- [x] **E05-11** Record execution details for each pipeline stage.
- [x] **E05-12** Create the pipeline configuration interface.
- [x] **E05-13** Create the interactive playground.
- [x] **E05-14** Display retrieved chunks and similarity scores.
- [x] **E05-15** Display the context provided to the LLM.
- [x] **E05-16** Display generated responses and citations.
- [x] **E05-17** Display token usage, cost, and latency.
- [x] **E05-18** Support pipeline duplication in the builder.
- [x] **E05-19** Expose retrieval decisions in the playground trace.

E05-01 adds the pipeline record and project-scoped create, list, view, rename, and delete routes. PostgreSQL integration tests verified CRUD, request validation, project isolation, and deletion with the owning project. [Pipeline API](../setup.md#pipeline-api)

E05-02 records immutable snapshots of the server defaults and adds project-scoped routes to publish, list, and view versions. PostgreSQL integration tests cover concurrent numbering, snapshot preservation after renames, parent scoping, input validation, and cascading deletion. [Pipeline version API](../setup.md#pipeline-version-api)

E05-03 reuses the index versioning from [E03](epic-03-retrieval-engine.md). Publishing a pipeline version selects one searchable, embedding-compatible index version in the same project. PostgreSQL integration tests cover sharing an index across pipelines, switching indexes in new versions, legacy versions, and rejection of missing, out-of-project, incompatible, or unavailable indexes. [Pipeline version API](../setup.md#pipeline-version-api)

E05-04 adds model selection to the ingestion API. Index publication derives one model from its member runs. Pipeline snapshots carry the selected index's embedding settings, and retrieval uses those settings for the question. PostgreSQL integration coverage with a mocked OpenAI transport verifies separate chunk sets for the same source, same-model reuse, rejection of mixed-model publication, snapshot configuration, and search with the selected model. [Document embedding configuration](../setup.md#document-embedding-configuration)

E05-05 lets users choose a supported generation model when publishing a pipeline version. PostgreSQL integration tests verify the default, rejection of unsupported models, and independent model choices across versions that share the same index. [Pipeline version API](../setup.md#pipeline-version-api)

E05-06 validates chunk size and overlap at ingestion and records the selected index's actual chunking settings when publishing a pipeline version. PostgreSQL integration coverage verifies rejection before run creation, acceptance at the size limit with zero overlap, and snapshots for indexes with shared or mixed chunking settings. [Ingestion API](../setup.md#document-ingestion-api) · [Pipeline version API](../setup.md#pipeline-version-api)

E05-07 stores `topK` and an optional `minSimilarity` per pipeline version using the same validation as standalone search. PostgreSQL integration tests verify defaults, inclusive bounds, rejected inputs, and independent settings across versions sharing an index. [Pipeline version API](../setup.md#pipeline-version-api)

E05-08 lets users keep the default generation template or supply their own instructions through the pipeline version API. PostgreSQL integration tests verify input boundaries, exact text preservation, and separation from the app's grounding instructions. [Pipeline version API](../setup.md#pipeline-version-api)

E05-09 executes the selected pipeline version using its saved index, retrieval settings, generation settings, and prompt. PostgreSQL integration tests with a mocked OpenAI transport verify the selected models, retrieval settings, separation of custom prompt text, citation validation, and version and index availability checks. The synchronous response includes ranked matches, generation context, and the grounded answer. [Pipeline run API](../setup.md#pipeline-run-api)

E05-10 records each accepted attempt before execution and returns the run ID on completion. PostgreSQL integration coverage verifies successful and failed outcomes, interrupted-run recovery, question removal when an index loses a source, and cascading project deletion. [Pipeline run API](../setup.md#pipeline-run-api)

E05-11 persists retrieval, context, and generation details with stage timing and status. PostgreSQL integration tests with a mocked provider cover completed, skipped, failed, and interrupted stages, source deletion clearing stage details, and project deletion removing traces. [Stage details and deletion](../../architecture/domain-model.md#implemented-pipeline-persistence)

E05-12 adds a project-scoped pipeline builder with pipeline creation, a searchable index picker, inherited embedding and chunking settings, editable generation and retrieval settings, custom prompt instructions, and immutable version history. A Chrome smoke test against a disposable PostgreSQL database verified creating a pipeline, filtering unavailable indexes, publishing two versions, inspecting the earlier snapshot, and switching projects. [Pipeline setup](../setup.md#web-app)

E05-13 adds a Playground for submitting questions to an index-bound pipeline version and viewing the answer and run ID. A Chrome test with a disposable database and mocked OpenAI provider verified selecting an earlier version, recovering from a provider error, receiving a grounded answer, and showing insufficient evidence for a separate run. [Playground setup](../setup.md#web-app)

E05-14 reads the saved retrieval stage by run ID and displays the original ranking, similarity scores, chunk text, and provenance in the Playground. PostgreSQL integration tests verify rank order, scoped access, empty and legacy runs, and source deletion. [Pipeline run API](../setup.md#pipeline-run-api)

E05-15 adds the saved context to the same run read and displays the passage text, source IDs, and byte ranges in the Playground. PostgreSQL integration tests verify that the saved passages match the provider payload, including when retrieval returned more chunks than fit the context budget. They also cover empty, legacy, and cleared context. [Pipeline run API](../setup.md#pipeline-run-api)

E05-16 adds the saved generation result to the run read. The Playground displays the saved answer and links its citations to the corresponding context passages. Integration tests cover the persisted answer and citations, skipped generation, legacy runs, and redaction after source deletion. [Pipeline run API](../setup.md#pipeline-run-api)

E05-17 displays saved generation input and output token counts, estimated generation cost, provider latency, and the elapsed run duration. PostgreSQL integration tests verify the duration against the stored timestamps and cover both reported and unavailable provider usage. [Run metrics](../setup.md#web-app)

E05-18 copies the selected snapshot into a new pipeline's first version. PostgreSQL integration tests verify scope, exact settings, index reuse, and empty run history. A Chrome check verified copying an earlier version and opening the new pipeline with its settings. [Pipeline version API](../setup.md#pipeline-version-api)

E05-19 displays the run's index, similarity metric, Top K, cutoff, match count, and retrieval status. Saved failures include their recorded reason. PostgreSQL integration tests verify that the trace uses the executed version's settings and distinguishes zero matches from unavailable or cleared results. Chrome checks covered a successful search, zero matches, and a failed embedding request. [Playground trace](../setup.md#web-app)

## Acceptance criteria

- Users can create, configure, duplicate, and version pipelines through a form with supported chunking, embedding, retrieval, model, and prompt settings.
- Orchestration uses the applicable index version and persists runs and stage details.
- The playground displays retrieved chunks and scores, retrieval decisions, context, answers and citations, token usage, estimated cost, latency, and the execution trace.

## Expected deliverable

Users can create, configure, version, and test multiple RAG pipelines.

[Back to the roadmap](../roadmap.md)
