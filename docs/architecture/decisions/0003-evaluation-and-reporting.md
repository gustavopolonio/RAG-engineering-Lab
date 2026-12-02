# ADR-0003 — Evaluation and reporting

**Status** Accepted on 2026-12-02 under authority delegated by the owner.

## Context

The evaluation framework named Retrieval Precision@K, Latency P50, Latency P95, and Error Rate without assigning them to an epic. Relevance labels must allow comparisons across chunking configurations.

## Decision

- Deliver all named evaluation metrics in the MVP. E06 implements Retrieval Precision@K. E07 reports Latency P50, Latency P95, and Error Rate.
- Use document-version relevance labels and deduplicate document matches within the original ranked Top-K chunks. Record scorer configuration, rationale, and supporting evidence. Compare candidates on the same dataset version and scoring configuration. The [metric catalog](../../evaluation/metrics.md) defines calculation rules and treatment of missing results.
- Use deterministic checks when practical and version rubrics and judge configurations. Validate structured judge outputs and treat them as estimates. Use experiment-specific targets when needed. MVP sign-off requires metric availability and comparable reporting, with no universal score threshold.

## Alternatives and consequences

Full metric coverage adds implementation work and gives comparisons visibility into retrieval quality and runtime reliability. Document-level labels simplify comparisons across chunking strategies. An evidence-level scorer would need versioned spans and its own matching rules.

## Implementation choices

Select the supported judge model, write versioned rubrics and prompts against the initial dataset, and specify safety constraints per applicable test case. Record provider pricing assumptions when cost reporting is implemented.
