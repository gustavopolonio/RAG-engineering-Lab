# ADR-0004 — Runtime, security, and deployment

**Status** Proposed

## Context

The MVP includes ingestion status and bounded batch evaluation. Asynchronous ingestion, background evaluation, cancellation, and recovery land in Phase 3. Authentication and project isolation are required before external access or acceptance of external users' private data. Basic security, logging, input validation, and error handling apply throughout development.

## Proposal

Plan for a local, private proof of concept and MVP. Defer the production background-job architecture until the requirements warrant it. Choose the MVP request and execution model to support ingestion status and bounded evaluation. Apply the existing external-access gate and review access control, document handling, and telemetry before production integrations.

## Alternatives and consequences

A durable job system early could support long-running work and recovery while increasing foundation scope. A simpler local execution model reduces setup and may constrain acceptable workload sizes. Confirm workload targets before deciding where work runs.

## Approval and open questions

- Confirm the local-only MVP assumption, MVP ingestion and evaluation execution boundaries, and the triggers for introducing background jobs.
- Decide identity and authorization models, upload and retention rules, telemetry redaction, and which data can be sent to third-party observability or evaluation services.
- Confirm responsibilities across Langfuse, OpenTelemetry, and LangSmith, and the production topology for AWS ECS, PostgreSQL and pgvector, and S3. Define rollout and operational requirements before deployment.
