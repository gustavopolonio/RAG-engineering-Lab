# E07 — Experiments and Comparison

**Phase** 1 · MVP

**Completion status** Complete. Experiment management, evaluation, the comparison dashboard, inspection, exports, and human review are implemented.

## Objective

Compare pipeline configurations on versioned inputs and explain observed trade-offs and failures.

## Scope

Experiment and run management, aggregate comparisons, a dashboard, per-case inspection, human review of judge scores, and JSON or CSV export.

## Dependencies

[E05](epic-05-pipeline-configuration-playground.md), [E06](epic-06-evaluation-engine.md).

## Tasks

- [x] **E07-01** Implement experiment management.
- [x] **E07-02** Select pipeline versions for comparison.
- [x] **E07-03** Select an evaluation dataset version.
- [x] **E07-04** Execute evaluation runs.
- [x] **E07-05** Aggregate evaluation metrics.
- [x] **E07-06** Compare multiple pipeline configurations.
- [x] **E07-07** Display quality, cost, and latency trade-offs.
- [x] **E07-08** Display individual test case results.
- [x] **E07-09** Inspect failed test cases.
- [x] **E07-10** Display retrieved context and generated responses.
- [x] **E07-11** Export evaluation results as JSON or CSV.
- [x] **E07-12** Create an experiment comparison dashboard.
- [x] **E07-13** Report Latency P50 and P95 in experiment comparisons.
- [x] **E07-14** Report Error Rate in experiment comparisons.
- [x] **E07-15** Implement human review and score correction.

E07-01 adds the project-scoped experiment table and CRUD API with a name and optional hypothesis description. PostgreSQL integration tests verify creation, listing, viewing, partial metadata updates and clearing, validation, project isolation, and cascade deletion. Pipeline and dataset selection follow in E07-02 and E07-03. [Experiment API](../setup.md#experiment-api)

E07-02 adds many-to-many associations between experiments and immutable pipeline versions. The API lists and transactionally replaces each experiment's selection, checks project ownership and execution compatibility, and accepts multiple versions of a pipeline. Integration tests cover version reuse, exact version identity, invalid and unavailable versions, concurrent replacements, and cascade cleanup. [Experiment pipeline version API](../setup.md#experiment-pipeline-version-api)

E07-03 adds an optional single dataset version reference and a persistent dataset lock timestamp to each experiment. Selection uses the batch runner's case count and source validation. Integration tests cover shared versions, draft reselection, lock enforcement, invalid and unavailable dataset versions, dependent dataset deletion, and project cleanup. E07-04 persists the lock on first admission. [Experiment dataset version API](../setup.md#experiment-dataset-version-api)

E07-04 links comparative evaluation runs to the experiment and groups each submission by execution UUID. Admission validates and persists all selected runs and locks the dataset in one transaction. The existing batch engine then executes versions sequentially within the shared request deadline and four-case concurrency limit. Integration tests cover repeated comparisons, standalone evaluations, sequential execution, the shared admission guard, rollback of invalid selections, deadline expiry, source deletion, and cascade cleanup. [Experiment execution API](../setup.md#experiment-execution-api)

E07-05 adds read-time aggregation of saved quality metrics, coverage, case counts, and telemetry for the runs in a selected experiment execution. The summary calculation is shared with individual evaluation history. Integration tests verify matching summaries, execution and project isolation, unavailable metrics during active or redacted runs, deadline and interruption handling, and history after pipeline selection changes. The endpoint makes no additional provider calls and adds no database schema changes. [Experiment metrics API](../setup.md#experiment-metrics-api)

E07-06 compares every surviving run in one experiment execution against a user-selected baseline. It includes immutable pipeline configurations, changed configuration sections, saved summaries, and signed score, coverage, token, and cost differences. Unit and integration tests cover three-way comparison, baseline switching, unknown values, project and execution scope, active and redacted runs, and history after the pipeline selection changes. [Experiment comparison API](../setup.md#experiment-comparison-api)

E07-07 adds the Experiments workspace with creation, saved configuration selection, execution history, and a responsive baseline comparison table. The shared summary computes average pipeline latency and measurement coverage from completed case telemetry. The UI presents quality, coverage, latency, token usage, configuration settings, and separate pipeline and judge costs. Unit and integration tests verify latency aggregation and signed differences. An isolated production-build browser smoke test with a mocked API verifies experiment creation, dataset and pipeline selection, execution, baseline switching, and mobile table scrolling. Per-case inspection, export, percentiles, Error Rate, and the remaining dashboard work follow in the later tasks. [Web app](../setup.md#web-app)

E07-08 aligns saved results by test case within one execution. The Experiments screen shows each question, execution status, quality scores, safety verdict, and changes from the selected baseline below the aggregate table. Integration tests cover scoped access, historical runs, incomplete results, and redaction. A production-build browser check with a mocked API verified baseline switching, failure labels, and mobile scrolling. [Experiment case results API](../setup.md#experiment-case-results-api)

E07-09 adds **Inspect** to affected results in the comparison table. The dialog distinguishes failed and skipped executions, scorer errors, zero scores, and safety violations. It reads saved rationales and error codes on demand and shows stage history for linked failed pipeline runs. A production-build browser check with mocked API responses verified failure details, retry, Escape dismissal, mobile sizing, and redaction. [Experiment case results API](../setup.md#experiment-case-results-api)

E07-10 extends **Inspect** to completed cases and reuses the Playground answer and context views. Citations link to the exact passages supplied to generation. The expandable ranking shows all retrieved chunks and similarity scores. Failed runs expose any completed retrieval and context stages. A production-build browser check with a mocked API verified citation navigation, a ranked chunk excluded from context, empty context, failed generation, redaction, mobile sizing, and the Playground. [Experiment case results API](../setup.md#experiment-case-results-api)

E07-11 adds downloads for the selected execution and baseline. JSON includes the comparison and detailed results. CSV contains one row per case and pipeline run. Unit tests cover CSV escaping and missing values. Integration tests cover scope, comparison parity, active runs, and redaction. A production-build browser check with a mocked API verified both downloads after switching the baseline, mobile layout, and retry after a failed request. [Experiment export API](../setup.md#experiment-export-api)

E07-12 rebuilds the web app from the owner's approved design and presents each execution as a dashboard with Overview, Test cases, and Configuration views. The overview combines headline metrics, a quality plot, and the questions that changed against the baseline. Browser checks at desktop and phone widths ran the web app against the API and PostgreSQL with a stand-in for OpenAI. They covered every section, failed and redacted runs, human review, and both exports. [Web app](../setup.md#web-app)

E07-13 calculates P50 and P95 from saved completed-case timings when reading summaries. Evaluation results, experiment comparisons, and both export formats show the percentiles with measurement counts. Comparisons include signed differences from the selected baseline. Unit and integration tests cover interpolation, unavailable measurements, and export parity. A production-build browser check with mocked results verified baseline changes and mobile layout. [Latency rules](../../evaluation/metrics.md#evaluation-latency-usage-and-cost)

E07-14 reports pipeline error rate, attempted cases, coverage, and separate scorer failures in evaluation summaries, experiment comparisons, and exports. The comparison shows the signed difference from the baseline in percentage points. Unit and integration tests cover unstarted cases, interrupted runs, scoring failures, and redaction. A production-build browser check with mocked data verified the denominator, coverage, baseline switching, and mobile layout. [Error rate rules](../../evaluation/metrics.md#mvp-calculation-rules)

E07-15 adds review and editing for scored LLM judgments in **Inspect**. The comparison shows original and human-reviewed scores, baseline differences, and review coverage. Both export formats include the verdict, reason, and timestamp. Integration tests verify eligibility, scope, edits, preservation of the original result, export parity, and redaction. A browser check with a mocked API verified saving, editing, reason validation, and refreshed comparisons. [Review API](../setup.md#evaluation-review-api)

## Acceptance criteria

- Users can select pipeline versions and an evaluation dataset version and execute reproducible comparisons using immutable version references.
- After admission of the first evaluation run, the experiment keeps its selected dataset version for subsequent comparisons.
- The dashboard presents aggregate quality, token usage, estimated cost, latency P50 and P95, Error Rate, and scoring coverage. Users can inspect per-case results, failures, retrieved context, and generated responses.
- Users can export evaluation results as JSON or CSV.
- Users can correct LLM judge scores and verdicts with a recorded reason, inspect the original judgment, and compare automated and human-reviewed aggregates with review coverage.

## Expected deliverable

Users can conduct reproducible experiments and compare RAG pipeline performance.

[Back to the roadmap](../roadmap.md)
