# Architecture decision records

The bootstrap sets project constraints, including the initial manual RAG stack. This index tracks decisions within those constraints. Each record states its approval and implementation status where applicable.

| Record | Status | Decision area |
| --- | --- | --- |
| [ADR-0001](0001-application-and-poc-boundaries.md) | Accepted | Terminal proof-of-concept shape, reuse expectations, and application boundaries |
| [ADR-0002](0002-versioning-and-data-lifecycle.md) | Accepted | Version identities, index compatibility, evidence provenance, duplicates, and deletion |
| [ADR-0003](0003-evaluation-and-reporting.md) | Proposed | MVP metric coverage, comparable scoring, and reporting conventions |
| [ADR-0004](0004-runtime-security-and-deployment.md) | Proposed | Local MVP operating model, job boundaries, and production integration and exposure gates |

Add a numbered record for each significant decision. Record its status, context, proposed or accepted decision, alternatives, consequences, and remaining questions. Record owner approval when a decision is accepted. Link superseding records when an accepted decision changes. Product scope questions live in the [PRD](../../product/prd.md).
