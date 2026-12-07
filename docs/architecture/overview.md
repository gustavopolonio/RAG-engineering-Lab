# Architecture overview

## Current state

The Phase 0 terminal program loads and chunks local Markdown documents, generates OpenAI embeddings, and stores and searches them in local PostgreSQL with pgvector. It builds a prompt from the retrieved text and generates cited answers through the Responses API. Live checks verified a supported answer and an insufficient-evidence response.

The Phase 1 workspace hosts the Next.js web app and the Express API. The [knowledge base workspace](../development/setup.md#web-app) manages project-scoped collections and source files, including ingestion status and cleanup. The local API serves `GET /health` and stores original TXT, Markdown, and PDF uploads on local disk with version metadata in PostgreSQL. [Document upload API](../development/setup.md#document-upload-api)

## Initial design

Start with a modular monolith. A Next.js web app calls an Express API that owns the application modules and orchestrates a custom RAG engine. PostgreSQL holds application data and retrieval indexes. Source file storage and OpenAI calls sit behind the relevant application or engine boundaries. Evaluation runs use the same pipeline behavior as the playground and compare versioned inputs.

| Boundary | Responsibility |
| --- | --- |
| Web | Projects, knowledge bases, pipeline configuration, retrieval inspection, playground, datasets, and experiments |
| Application modules | Project, knowledge base, document, pipeline, dataset, and experiment workflows |
| RAG engine | Ingestion and query orchestration through strategy contracts independent of application business logic |
| Evaluation | Metric contracts, scorers, and runner for individual and batch evaluation |
| Integrations | Persistence, file storage, and provider adapters |

The local MVP runs ingestion and evaluation in the API process. Phase 3 adds durable jobs and a worker deployment from the same codebase. See the [runtime decision](decisions/0004-runtime-security-and-deployment.md).

Support interchangeable document loaders, text extractors, chunkers, embedding providers, retrievers, rerankers, query transformers, context builders, generation providers, evaluation metrics, and evaluation scorers. Semantic, keyword, and hybrid retrieval share a retriever contract. Apply the same interchangeability to chunking, generation, and evaluation. Use separation of concerns, composition, strategies, adapters, or dependency injection where they solve a concrete problem. Use a repository pattern where justified. Consider microservices only when a concrete technical requirement warrants them.

## Candidate repository layout

The accepted [foundation decision](decisions/0001-application-and-poc-boundaries.md) places the Phase 0 terminal program in `poc/` and introduces the application workspace in Phase 1. Use this candidate layout when work starts on the application and create directories and abstractions as needed.

```text
apps/
├── web/
└── api/
    └── src/
        ├── modules/        (projects, knowledge-base, documents, pipelines, datasets, experiments)
        ├── rag/            (ingestion, chunking, embeddings, retrieval, reranking,
        │                    query-transformation, context, generation, orchestration)
        ├── evaluation/     (metrics, scorers, runner)
        ├── providers/
        ├── database/
        ├── middlewares/
        ├── config/
        └── shared/
packages/
└── shared/
docs/
docker-compose.yml
pnpm-workspace.yaml
README.md
```

See the [technology stack](tech-stack.md), [domain model](domain-model.md), [RAG pipeline](rag-pipeline.md), and [decision records](decisions/README.md).
