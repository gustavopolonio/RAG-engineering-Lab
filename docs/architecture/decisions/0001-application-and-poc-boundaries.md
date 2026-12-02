# ADR-0001 — Application and proof-of-concept boundaries

**Status** Proposed

## Context

Phase 0 validates the manual RAG path through a small terminal proof of concept before the application foundation. The bootstrap proposes a modular monolith with replaceable RAG strategies and leaves the final repository layout open.

## Proposal

Run the proof of concept as a minimal local TypeScript program. Exercise real OpenAI embeddings and generation with PostgreSQL and pgvector. Record the findings before deciding which proof-of-concept code should carry forward. Introduce the web and API applications and workspace structure in Phase 1. Keep orchestration and strategy contracts separate from business workflows and add packages when a consumer needs them.

## Alternatives and consequences

Creating the app workspace during the proof of concept could make imports easier to reuse and would pull application foundation work forward. Keeping Phase 0 small makes the end-to-end evidence available earlier. Phase 1 may adapt its code as application boundaries become concrete.

## Approval and open questions

Confirm the Phase 0 isolation and reuse approach and the [candidate application layout](../overview.md#candidate-repository-layout). The exact proof-of-concept location, package boundaries, model defaults, and initial chunk size and overlap remain open. The values in the user-flow example illustrate a comparison.
