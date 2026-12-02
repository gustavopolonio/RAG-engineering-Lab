# Technology stack

The table records the bootstrap stack. The roadmap and approved decisions govern when each component is introduced. Versions and compatibility are checked against current official documentation before installation.

| Area | Specified stack | Timing |
| --- | --- | --- |
| Web | Next.js, React, TypeScript, Tailwind CSS, shadcn/ui | MVP |
| API | Node.js, Express.js, TypeScript, Drizzle ORM, Zod runtime validation | Application foundation |
| Data and search | PostgreSQL, pgvector, PostgreSQL Full Text Search | PostgreSQL and pgvector for the proof of concept and MVP, Full Text Search in Phase 2 |
| AI | OpenAI API and SDK, Embeddings API, Responses API, Structured Outputs, Tool Calling, custom RAG | Manual RAG first, structured judge outputs in MVP, retrieval through Tool Calling in Phase 2 |
| Frameworks | LangChain.js and LangSmith | Dedicated Phase 3 integration alongside custom RAG |
| File storage | Local file storage, Amazon S3 | Local initially, S3 for future production deployment |
| Observability | Pino, Langfuse, OpenTelemetry, LangSmith | Pino for structured logging in MVP. Langfuse, OpenTelemetry, and LangSmith in Phase 3 |
| Tests | Vitest, unit and integration tests, end-to-end tests as appropriate | MVP test infrastructure, core validation throughout |
| Infrastructure | Docker, Docker Compose, GitHub Actions CI/CD, AWS ECS | Local Docker Compose in the foundation. CI/CD and AWS ECS for future deployment |
| Repository | Monorepo, pnpm workspaces, ESLint, Prettier | Application foundation |

Use TypeScript throughout the application and Node.js for backend development. Keep Python out of the project. Implement initial RAG manually with the OpenAI SDK, PostgreSQL, and pgvector. Introduce LangChain.js and LangSmith in their dedicated [epic](../development/epics/epic-10-langchain-langsmith.md). Keep dependencies and abstractions justified and use stable, supported versions.

See [setup](../development/setup.md) for environment status and [decisions](decisions/README.md) for proposals.
