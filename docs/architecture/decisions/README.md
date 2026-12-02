# Architecture decision records

The bootstrap sets project constraints, including the initial manual RAG stack. The records here describe choices within those constraints. All four records are **Proposed** and require owner approval before their decisions are treated as accepted.

| Record | What needs approval |
| --- | --- |
| [ADR-0001](0001-application-and-poc-boundaries.md) | Terminal proof-of-concept shape, reuse expectations, and application boundaries |
| [ADR-0002](0002-versioning-and-data-lifecycle.md) | Version identities, index compatibility, evidence provenance, duplicates, and deletion |
| [ADR-0003](0003-evaluation-and-reporting.md) | MVP metric coverage, comparable scoring, and reporting conventions |
| [ADR-0004](0004-runtime-security-and-deployment.md) | Local MVP operating model, job boundaries, and production integration and exposure gates |

Add a numbered record for each significant decision. Record its status, context, proposed or accepted decision, alternatives, consequences, and remaining questions. Record owner approval when a decision is accepted. Link superseding records when an accepted decision changes. Product scope questions live in the [PRD](../../product/prd.md).
