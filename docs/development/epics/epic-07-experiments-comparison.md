# E07 — Experiments and Comparison

**Phase** 1 · MVP

**Completion status** Planned

## Objective

Compare pipeline configurations on versioned inputs and explain observed trade-offs and failures.

## Scope

Experiment and run management, aggregate comparisons, a dashboard, per-case inspection, and JSON or CSV export.

## Dependencies

[E05](epic-05-pipeline-configuration-playground.md), [E06](epic-06-evaluation-engine.md).

## Tasks

- [ ] **E07-01** Implement experiment management.
- [ ] **E07-02** Select pipeline versions for comparison.
- [ ] **E07-03** Select an evaluation dataset version.
- [ ] **E07-04** Execute evaluation runs.
- [ ] **E07-05** Aggregate evaluation metrics.
- [ ] **E07-06** Compare multiple pipeline configurations.
- [ ] **E07-07** Display quality, cost, and latency trade-offs.
- [ ] **E07-08** Display individual test case results.
- [ ] **E07-09** Inspect failed test cases.
- [ ] **E07-10** Display retrieved context and generated responses.
- [ ] **E07-11** Export evaluation results as JSON or CSV.
- [ ] **E07-12** Create an experiment comparison dashboard.

### Proposed delivery placement

The bootstrap specifies this work. Placement in this epic needs owner confirmation.

- [ ] **E07-13** Report Latency P50 and P95 in experiment comparisons.
- [ ] **E07-14** Report Error Rate in experiment comparisons.

## Acceptance criteria

- Users can select pipeline versions and an evaluation dataset version and execute reproducible comparisons using immutable version references.
- The dashboard presents aggregate quality, cost, and latency and lets users inspect per-case results, failures, retrieved context, and generated responses.
- Users can export evaluation results as JSON or CSV.

## Expected deliverable

Users can conduct reproducible experiments and compare RAG pipeline performance.

[Back to the roadmap](../roadmap.md)
