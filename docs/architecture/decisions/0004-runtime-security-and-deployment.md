# ADR-0004 — Runtime, security, and deployment

**Status** Accepted on 2026-12-02 under authority delegated by the owner.

## Context

The MVP includes ingestion status and bounded batch evaluation. Asynchronous ingestion, background evaluation, cancellation, and recovery land in Phase 3. Authentication and project isolation are required before external access or acceptance of external users' private data. Basic security, logging, input validation, and error handling apply throughout development.

## Decision

### Local proof of concept and MVP

- Run the local web, API, and database with loopback access by default. Work with sample data or owner-controlled data suitable for the configured providers. External access and intake of external users' private data require authentication, authorization, and verified project isolation.
- Execute ingestion and evaluation in the API process within the initiating request. Persist ingestion and evaluation status and completed results. Bound request time, upload and batch size, and evaluation concurrency. Start with one case at a time per batch and cap total in-process work.
- Record a failure for timed-out or interrupted work. Preserve completed results and provide an explicit retry path. Durable background execution, cancellation, and automated recovery belong to Phase 3. If MVP workload targets cannot fit inside the request and resource bounds, revisit delivery order before expanding scope.

### Production

- Use an OIDC-compatible identity provider for authentication and enforce project membership in the application for access to project data.
- Deploy the web and API containers to AWS ECS alongside a separate worker deployment from the same codebase. Use a durable queue for ingestion and evaluation jobs, private managed PostgreSQL with pgvector, and private S3 for source files. Select the identity provider, queue service, and deployment configuration in Phase 3.
- Keep Pino as the application logging layer. Use OpenTelemetry for vendor-neutral telemetry, Langfuse for LLM observability, and LangSmith for framework tracing and evaluation. Compare Langfuse and LangSmith on the same representative runs where possible.
- Use metadata-only telemetry by default. Keep credentials, raw prompts, retrieved content, and private data out of logs and external traces unless content sharing with a specific provider has been explicitly approved. Credentials always stay out of telemetry.

## Alternatives and consequences

A request-bound MVP keeps the local environment small and limits supported workload size. A separate worker deployment later supports long-running work while preserving the modular monolith and job boundaries.

## Implementation choices

Set request deadlines, upload and batch limits, and the process-wide concurrency cap when testing the MVP with representative workloads. Define production roles, queue semantics, telemetry redaction rules, and rollout and recovery procedures during Phase 3. Follow the [data lifecycle decision](0002-versioning-and-data-lifecycle.md) for retention and deletion.
