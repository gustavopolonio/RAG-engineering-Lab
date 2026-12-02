# E11 — Production Readiness

**Phase** 3 · Framework integration and production readiness

**Completion status** Planned

## Objective

Make the platform secure, observable, operable, and deployable.

## Scope

External access controls, durable operations, defenses and limits, telemetry, storage, database performance, production images, CI/CD, AWS deployment, and operating documentation. Basic security, logging, validation, and error handling apply throughout development. See the [runtime and security decision](../../architecture/decisions/0004-runtime-security-and-deployment.md).

## Dependencies

[E07](epic-07-experiments-comparison.md). E10 is required for the Langfuse and LangSmith comparison. External access or acceptance of external users' private data requires authentication, authorization, and project isolation first. Cloud and production actions require owner authorization.

## Tasks

- [ ] **E11-01** Implement authentication.
- [ ] **E11-02** Implement authorization and project isolation.
- [ ] **E11-03** Implement API rate limiting.
- [ ] **E11-04** Implement asynchronous document ingestion.
- [ ] **E11-05** Implement background evaluation jobs.
- [ ] **E11-06** Implement execution cancellation.
- [ ] **E11-07** Implement retry and failure recovery mechanisms.
- [ ] **E11-08** Implement prompt injection defenses.
- [ ] **E11-09** Implement sensitive data protection.
- [ ] **E11-10** Implement document upload security.
- [ ] **E11-11** Implement execution cost limits.
- [ ] **E11-12** Integrate Langfuse.
- [ ] **E11-13** Integrate OpenTelemetry.
- [ ] **E11-14** Compare observability capabilities across Langfuse and LangSmith.
- [ ] **E11-15** Improve database indexing and query performance.
- [ ] **E11-16** Integrate Amazon S3.
- [ ] **E11-17** Configure production Docker images.
- [ ] **E11-18** Configure CI/CD.
- [ ] **E11-19** Deploy the application to AWS.
- [ ] **E11-20** Document operational and deployment procedures.

## Acceptance criteria

- Authentication and project isolation are verified before external access or intake of external users' private data. Verify that authorization enforces project boundaries.
- API rate limits, execution cost limits, prompt injection defenses, sensitive data protections, and document upload safeguards are verified.
- Ingestion and evaluation use durable background jobs with cancellation, retry, and recovery. Langfuse and OpenTelemetry are integrated, and Langfuse and LangSmith observability have been compared using the telemetry rules in the [runtime decision](../../architecture/decisions/0004-runtime-security-and-deployment.md).
- Database performance improvements, S3 integration, production images, CI/CD, and the authorized AWS deployment are verified and operational procedures are documented.

## Expected deliverable

A secure, observable, and deployable RAG experimentation platform.

[Back to the roadmap](../roadmap.md)
