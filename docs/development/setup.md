# Local development setup

## Current state

The workspace contains project documentation and the Phase 0 sample corpus. Setup commands, dependency versions, environment variable names, and runnable services will be documented and verified as the proof of concept and application foundation are implemented.

## Phase 0 requirements

The [terminal proof of concept](epics/epic-00-planning-and-poc.md) needs a supported Node.js and TypeScript toolchain, PostgreSQL with pgvector, OpenAI API access with access to the selected embedding and generation models. Its fictional DemoShop Markdown files live in [poc/knowledge-base](../../poc/knowledge-base/). Keep provider credentials and database connection details in local configuration outside source control.

## Phase 1 requirements

The [project foundation](epics/epic-01-project-foundation.md) introduces pnpm workspaces, Docker Compose, the web and API applications, Drizzle migrations, environment validation, and the lint, format, and test toolchain. Document supported versions, required settings and safe examples, database initialization, and verified commands for startup, tests, linting, and type checking as each becomes available. See the [technology stack](../architecture/tech-stack.md) for planned components.

Local services use loopback access by default. The [runtime decision](../architecture/decisions/0004-runtime-security-and-deployment.md) defines the data, execution, and access boundaries.
