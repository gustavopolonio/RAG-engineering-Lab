# ADR-0003 — Evaluation and reporting

**Status** Proposed

## Context

The evaluation framework names Retrieval Precision@K, Latency P50, Latency P95, and Error Rate, while the MVP epics have no explicit tasks for those measures. The framework also expects relevance labels that allow comparisons across chunking configurations.

## Proposal

Use versioned evaluation inputs and comparable settings, record the scoring method and supporting evidence, and plan explicit work for each framework metric. Confirm the MVP placement of the unassigned metrics before using them as release criteria. Define retrieval matching and deduplication at the approved relevance-label granularity. Use structured judge outputs and keep judge scores open to review.

## Alternatives and consequences

Confirming all named measures for the MVP gives comparison reports wider coverage and adds implementation work. Deferring some requires explicit scope approval and a delivery assignment. Document-level labels simplify comparison across chunking strategies. Evidence-level labels can distinguish finer retrieval behavior and need a matching rule.

## Approval and open questions

Approve MVP metric coverage and delivery placement. Before implementation, define score scales and rubrics, judge model and prompt defaults, safety violation criteria, evidence matching, aggregation and error handling, latency measurement boundaries, percentile method, and cost estimation inputs. Confirm whether any release or comparison thresholds are needed. The [metric catalog](../../evaluation/metrics.md) records the source definitions.
