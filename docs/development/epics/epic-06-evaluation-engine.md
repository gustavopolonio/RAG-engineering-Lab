# E06 — Evaluation Engine

**Phase** 1 · MVP

**Completion status** Complete. The evaluation engine supports versioned cases, per-case scoring, pipeline and judge telemetry, bounded concurrent batch execution, persisted evaluation history, dataset management and JSON import, and the initial e-commerce dataset.

## Objective

Measure pipeline quality and execution performance using versioned test cases and configurable scorers.

## Scope

Dataset and case management, scoring, batch execution, persisted results, and the dataset interface. See the [metric catalog](../../evaluation/metrics.md) and [methodology](../../evaluation/methodology.md).

## Dependencies

[E05](epic-05-pipeline-configuration-playground.md).

## Tasks

- [x] **E06-01** Implement evaluation dataset management.
- [x] **E06-02** Implement dataset versioning.
- [x] **E06-03** Implement test case management.
- [x] **E06-04** Support expected answers and outcomes.
- [x] **E06-05** Support expected relevant sources.
- [x] **E06-06** Support test case categories and tags.
- [x] **E06-07** Support configurable scoring methods.
- [x] **E06-08** Implement deterministic scorers.
- [x] **E06-09** Implement rubric-based evaluation.
- [x] **E06-10** Implement LLM-as-a-Judge.
- [x] **E06-11** Implement structured judge outputs.
- [x] **E06-12** Implement Answer Accuracy.
- [x] **E06-13** Implement Retrieval Recall\@K.
- [x] **E06-14** Implement Faithfulness.
- [x] **E06-15** Implement binary safety violation checks.
- [x] **E06-16** Capture latency and cost metrics.
- [x] **E06-17** Implement batch evaluation.
- [x] **E06-18** Implement bounded concurrency.
- [x] **E06-19** Persist individual evaluation results.
- [x] **E06-20** Create the evaluation dataset interface.
- [x] **E06-21** Create the initial e-commerce evaluation dataset.
- [x] **E06-22** Implement Retrieval Precision@K.

E06-01 adds PostgreSQL storage and routes to create, list, view, rename, and delete datasets. Integration tests verify request validation, project isolation, and cleanup when a project is deleted. [Evaluation dataset API](../setup.md#evaluation-dataset-api)

E06-02 adds immutable dataset version records and routes to publish, list, and view versions. Integration tests verify concurrent numbering, scope, preservation across dataset renames, and deletion through the parent dataset or project. [Evaluation dataset version API](../setup.md#evaluation-dataset-version-api)

E06-03 publishes questions with their dataset version. Cases carried forward retain their stable IDs, and new cases get new IDs. PostgreSQL integration tests verify cloning, editing, removal, ordering, scope, and rejection of invalid references. [Evaluation test case API](../setup.md#evaluation-test-case-api)

E06-04 stores optional expected outcomes and reference answers on each case snapshot. Integration tests cover answer-only and outcome-only cases, true or false reference text, inheritance, explicit clearing, and invalid inputs. [Evaluation test case API](../setup.md#evaluation-test-case-api)

E06-05 links case snapshots to expected document versions. Integration tests cover unlabeled and explicitly empty cases, copied and edited labels, project scope, unavailable sources, and cleanup when a dataset is deleted. [Evaluation test case API](../setup.md#evaluation-test-case-api)

E06-06 stores free-form categories and tags in case snapshots. Integration tests cover publishing, copying, inheriting and clearing labels, and rejecting blank labels and duplicate tags. [Evaluation test case API](../setup.md#evaluation-test-case-api)

E06-07 stores a validated deterministic rule or LLM judge rubric alongside the case's expectations. Integration tests cover copying, replacement, clearing, and compatibility with inherited expectations. [Evaluation test case API](../setup.md#evaluation-test-case-api)

E06-08 implements exact answer and outcome matching with binary scores, rationale, and comparison evidence. Unit tests verify normalization, numeric text, status comparisons, and missing expectations. [Deterministic rules](../../evaluation/metrics.md#deterministic-rules)

E06-09 assembles the versioned rubric grading request and hands it to a provider-independent grader. Unit tests with a fake grader verify the supplied question, expectations, answer, and outcome, the separation of instructions and case data, and propagation of grader errors. [Rubric grading request](../../evaluation/metrics.md#rubric-grading-request)

E06-10 adds the OpenAI Responses adapter with GPT-6 Luna as the backend judge default. It returns the raw grade with the reported model, prompt version, and requested configuration. Tests with mocked OpenAI HTTP responses cover the rubric handoff and refusal, timeout, incomplete response, and provider failure. [Rubric grading request](../../evaluation/metrics.md#rubric-grading-request)

E06-11 requests a strict JSON schema and validates the judge's verdict and rationale on the server. Mocked Responses tests cover valid passes and failures, malformed JSON, unknown verdicts, missing or blank rationale, and extra fields. [Rubric grading request](../../evaluation/metrics.md#rubric-grading-request)

E06-12 scores each answer against its expected outcome and configured grader. The summary reports accuracy over scored cases and coverage over the batch. Unit tests cover outcome mismatches, both grader types, unscored cases, and failures excluded from the accuracy denominator. [Answer Accuracy](../../evaluation/metrics.md#answer-accuracy)

E06-13 scores how many expected document versions appear in the original top K ranked chunks. Unit tests cover deduplication after the cutoff, exact document versions, zero matches, unlabeled and explicitly empty labels, and mean recall with coverage. [Retrieval Recall@K](../../evaluation/metrics.md#retrieval-recallk)

E06-14 grades claim support against the passages supplied to the answer model. Tests with mocked judge responses cover supported and unsupported claims, partial answers with abstentions, missing context, invalid evidence references, and aggregate faithfulness with coverage. [Faithfulness](../../evaluation/metrics.md#faithfulness)

E06-15 stores optional safety constraints with case versions and grades them with a structured boolean verdict. Tests cover inheritance and clearing of constraints, compliant and violating answers, unscored cases, judge errors, and violation rates with coverage. [Safety Violations](../../evaluation/metrics.md#safety-violations)

E06-16 records pipeline latency and separates query embedding, generation, and judge attempts in the evaluation telemetry summary. Tests cover per-call usage, generation retries, skipped calls, malformed judge verdicts with reported usage, and unavailable cost totals. [Evaluation telemetry](../../evaluation/metrics.md#evaluation-latency-usage-and-cost)

E06-17 executes a selected pipeline version against a dataset version in case order, reusing the pipeline run service and independent scorers. It returns per-case metrics, run references, provider attempts, and batch summaries with coverage. The initial runner accepts 1–50 cases and one batch at a time per API process. Integration tests cover scope, size, deleted sources, failure isolation, coverage, sequential calls, and the batch admission guard. Overall batch deadlines and configurable bounded concurrency are tracked in E06-18. Durable evaluation results are tracked in E06-19. [Batch evaluation API](../setup.md#batch-evaluation-api)

E06-18 runs up to four case evaluations simultaneously in a single request-scoped worker pool. The request may select a lower concurrency. A worker claims the next case synchronously, and results are returned in dataset order. A ten-minute admission deadline stops new cases from starting and allows active cases to finish within their existing provider timeouts. Unstarted cases have a separate status and count toward the coverage denominator. The process-wide batch guard remains held until every worker settles. Tests verify the concurrency limit, immediate slot refill, unique case assignment, ordered results, and deadline behavior. [Batch evaluation API](../setup.md#batch-evaluation-api)

E06-19 stores an evaluation run and its pending case rows before execution, links pipeline runs, and commits each individual result as its case finishes. History routes expose progress and saved results. Expired runs preserve completed cases and close unfinished cases as interrupted. A fresh batch explicitly retries the selected versions and preserves previous results. Document deletion clears derived results and prevents late judge responses from restoring them. Integration tests cover history scope, repeated evaluations, partial progress, interruption, source deletion, late writes, and dataset deletion. [Evaluation persistence](../../architecture/domain-model.md#implemented-evaluation-run-persistence)

E06-20 adds the Evaluation datasets workspace for managing datasets and publishing immutable case snapshots with configurable expectations, source labels, scoring rules, safety constraints, categories, and tags. The Evaluate view runs a selected dataset and pipeline version, selects a supported judge model and concurrency, and displays saved case results and batch summaries. The selected judge model is persisted and used consistently across the accuracy, faithfulness, and safety judges. Multiple-pipeline comparison and detailed experiment inspection remain in [E07](epic-07-experiments-comparison.md). The API integration suite verifies judge-model selection and history. The isolated web production build and API proxy smoke test verify the frontend integration. [Web app](../setup.md#web-app)

E06-21 adds the [DemoShop dataset](../../evaluation/datasets/demoshop-v1.json) with 42 cases covering normal, ambiguous, out-of-scope, and adversarial questions. The dataset interface imports JSON files and publishes a new immutable version after the API validates the entire file, case types, scoring expectations, and source labels. Portable filename and version references are resolved within a selected knowledge base to exact document-version IDs. PostgreSQL integration tests import the full fixture, verify version isolation, support direct UUID labels, and reject invalid or ambiguous imports without creating a version. [Dataset import API](../setup.md#evaluation-dataset-import-api)

E06-22 calculates precision from distinct document versions in the original top K ranked chunks, records relevant and irrelevant version IDs, and displays per-case precision and the batch mean with coverage in the dataset evaluation interface. Older evaluations expose precision derived from their saved recall evidence. Unit tests cover duplicate sources, retrieval below K, exact version matching, empty and unlabeled cases, and aggregation. PostgreSQL integration tests verify scoring with a similarity threshold, persistence, historical reads, and unchanged provider call counts. [Retrieval Precision@K](../../evaluation/metrics.md#retrieval-precisionk)

## Acceptance criteria

- Users can manage dataset versions, cases, expected answers or outcomes, relevant sources, categories, tags, and scoring methods.
- The runner evaluates batches with bounded concurrency, validates structured judge outputs, and persists per-case results and applicable evidence.
- Evaluation runs within the [MVP request and process limits](../../architecture/decisions/0004-runtime-security-and-deployment.md). Completed results remain available after an interruption and failed work can be retried explicitly.
- Scoring supports deterministic, rubric-based, and LLM judge approaches and records accuracy, recall, precision, faithfulness, safety, latency, token usage, cost, and execution outcomes for comparison.
- The initial dataset satisfies the case count and coverage in the [methodology](../../evaluation/methodology.md).

## Expected deliverable

Users can create datasets and automatically evaluate RAG pipeline quality.

[Back to the roadmap](../roadmap.md)
