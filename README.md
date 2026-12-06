# RAG Engineering Lab

RAG Engineering Lab is a domain-agnostic playground for developers to configure, inspect, and compare Retrieval-Augmented Generation (RAG) pipelines. It is an educational and portfolio project that treats evaluation and the ability to explain results as core product capabilities.

The initial architecture decisions are accepted. The Phase 0 terminal program loads and chunks the sample corpus, generates OpenAI embeddings, and stores and searches them in PostgreSQL with pgvector. It uses the retrieved passages to generate cited answers through the OpenAI Responses API.

The MVP includes a Next.js workspace for managing knowledge bases and processing source files, backed by an Express API and PostgreSQL with pgvector. After [local setup](docs/development/setup.md#phase-1-requirements), run `pnpm dev` from the repository root.

| Find | Start here |
| --- | --- |
| Product scope, MVP completion criteria, and open product questions | [Product requirements](docs/product/prd.md) |
| User journeys and planned screens | [User flows](docs/product/user-flows.md) |
| Topics to study and practice | [Learning objectives](docs/product/learning-objectives.md) |
| System design, technology, data model, and RAG stages | [Architecture overview](docs/architecture/overview.md) |
| Accepted and proposed architecture decisions | [Architecture decision records](docs/architecture/decisions/README.md) |
| Implementation sequence, status, and task checklists | [Roadmap](docs/development/roadmap.md) |
| Environment prerequisites and setup status | [Local setup](docs/development/setup.md) |
| Engineering workflow and quality requirements | [Development conventions](docs/development/conventions.md) |
| Metric definitions and experiment procedure | [Metrics](docs/evaluation/metrics.md) and [methodology](docs/evaluation/methodology.md) |
| Run records and technical lessons | [Experiments](docs/experiments/README.md) and [learning notes](docs/learning/README.md) |
| Instructions for development agents | [AGENTS.md](AGENTS.md) |

[PROJECT_BOOTSTRAP.md](PROJECT_BOOTSTRAP.md) is the historical specification. Maintain current requirements, status, and decisions in the documents linked above.
