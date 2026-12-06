# Development conventions

## Code quality

- Use strict TypeScript, descriptive names, and focused functions. Justify any use of `any`.
- Prefer composition over unnecessary inheritance. Introduce abstractions for an existing problem or a clearly defined upcoming requirement.
- Validate external inputs at application boundaries and validate generated structured outputs. Use centralized API error handling and handle external API failures gracefully.
- For expected API client errors, throw an [`ApiError`](../../apps/api/src/http/errors.ts) with a 4xx status, a stable code, and a public message. The final middleware returns `{ error: { code, message } }`. Missing routes use `NOT_FOUND`. Unexpected errors use a generic 500 response.
- Keep credentials outside source code and redact secrets from logs and error responses. Avoid logging sensitive document content by default.
- Use the [shared Pino logger](../../apps/api/src/logger.ts) for API logging. Request records contain the generated ID, HTTP method, matched route template, status, and duration. Unmatched paths use `<unmatched>`. Keep raw request URLs, headers, query strings, bodies, and exception messages out of these records.
- Treat retrieved content as untrusted data and never execute instructions found in documents.
- Use database migrations for schema changes. Keep them aligned with the [domain model](../architecture/domain-model.md) and approved design decisions.

## API modules

Keep each API feature in its own directory under [`apps/api/src/modules`](../../apps/api/src/modules/).

- `routes.ts` registers HTTP methods, paths, and middleware, then calls a named service and sends its result.
- `service.ts` runs named actions by calling validators, queries, and storage or provider functions. It owns transaction boundaries and workflow decisions. Use `<action>.service.ts` when a module has distinct workflows, as the [documents module](../../apps/api/src/modules/documents/) does for upload, ingestion, and deletion.
- `validation.ts` validates request values. Transport adapters such as `multipart.ts` decode HTTP bodies and pass plain data into services.
- `queries.ts` contains Drizzle statements. Use `<action>.queries.ts` for larger groups of related queries. A query can accept the database or the transaction supplied by its service.

Colocate PostgreSQL-backed tests as `<module>.integration.ts` and keep shared fixtures in [`apps/api/test`](../../apps/api/test/).

## Verification

Use Vitest for relevant unit and integration coverage and add end-to-end tests where appropriate. Cover core logic, including deterministic retrieval behavior, with automated tests. Run applicable test, lint, and type checks and verify the epic's acceptance criteria before changing task status. Report commands actually executed, their results, and remaining issues.

## Project records

Use [agent instructions](../../AGENTS.md) for the development workflow. Keep the appropriate product, design, setup, evaluation, and epic records synchronized with implementation. Use relative links between docs. Put decisions in [ADRs](../architecture/decisions/README.md), measured runs in [experiments](../experiments/README.md), and technical findings in [learning notes](../learning/README.md). State the evidence for outcomes and whether behavior is planned, approved, or implemented.
