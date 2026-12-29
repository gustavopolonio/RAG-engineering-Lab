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

## Human review amendment

**Status** Accepted by the owner on 2026-12-20. Implemented in E07-15.

LLM judges may disagree with a human assessment of the same answer and evidence. Allow human corrections to judge-based answer accuracy, faithfulness, and safety verdicts. Retain the original automated score, rationale, and evidence. Store the human-assigned verdict and reason separately and expose both in the result.

Support automated aggregates and human-reviewed aggregates that use the correction where one exists and the original score for other cases. Identify the score basis and review coverage in comparisons. Include review provenance in exported results so reported metrics remain reproducible. [Review persistence](../domain-model.md#implemented-evaluation-run-persistence) · [Review API](../../development/setup.md#evaluation-review-api)

See [E07-15](../../development/epics/epic-07-experiments-comparison.md#tasks).
