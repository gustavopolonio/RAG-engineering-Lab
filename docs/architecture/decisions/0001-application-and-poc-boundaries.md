# ADR-0001 — Application and proof-of-concept boundaries

**Status** Accepted on 2026-12-02 with owner approval.

## Context

Phase 0 validates the manual RAG path through a small terminal proof of concept before the application foundation. The bootstrap proposes a modular monolith with replaceable RAG strategies and leaves the final repository layout open.

## Decision

Run the proof of concept as a minimal local TypeScript program in `poc/`. Exercise real OpenAI embeddings and generation with PostgreSQL and pgvector. Record the findings before deciding which proof-of-concept code should carry forward. Introduce the web and API applications and pnpm workspace in Phase 1. Keep orchestration and strategy contracts separate from business workflows and add shared packages when a consumer needs them.

## Alternatives and consequences

Creating the app workspace during the proof of concept could make imports easier to reuse and would pull application foundation work forward. Keeping Phase 0 small makes the end-to-end evidence available earlier. Phase 1 may adapt its code as application boundaries become concrete.

## Implementation choices

Use the [application layout](../overview.md#candidate-repository-layout) as a starting point. Decide package boundaries as consumers emerge. Select model defaults and initial chunk size and overlap during Phase 0 and record the values used. The settings in the user-flow example illustrate a comparison.
