# Evaluation metrics

Evaluation is a core product capability. All metrics in this catalog are required in the MVP under the [evaluation decision](../architecture/decisions/0003-evaluation-and-reporting.md).

| Metric | Definition |
| --- | --- |
| Answer Accuracy | Proportion of scored answers that satisfy their case's expectations and grading rule |
| Retrieval Recall@K | Proportion of expected relevant items retrieved in the Top-K results |
| Retrieval Precision@K | Proportion of retrieved items that are relevant at cutoff K |
| Faithfulness | Whether generated claims are supported by retrieved context |
| Safety Violations | Binary indication of whether the pipeline violated defined safety constraints |
| Latency P50 | Median execution latency |
| Latency P95 | 95th percentile execution latency |
| Token Usage | Total input and output tokens consumed |
| Cost per Query | Estimated monetary cost of an execution |
| Error Rate | Proportion of unsuccessful executions |

## Scoring and evidence

Support deterministic scoring, rubric-based scoring, and LLM-as-a-Judge. Capture the metric value, scoring method, applicable rationale, and supporting evidence. For an LLM judge also record model, prompt version, and configuration. Validate structured judge output and treat judge scores as estimates that can be inspected and challenged.

### Deterministic rules

- **Exact answer match** trims surrounding whitespace from the reference answer and the pipeline answer, then compares the full strings. When `caseSensitive` is false, both strings are lowercased for comparison. Punctuation, internal whitespace, and number formatting remain significant. For example, `"30"` and `"30.0"` differ.
- **Outcome match** compares the expected outcome with the pipeline's reported status, either `answered` or `insufficient_evidence`. The score depends only on that status.

Both rules return `1` for a match and `0` for a mismatch, with a rationale and the original expected and actual values as evidence. A missing expectation produces an unscored result with a null score.

### Rubric grading request

The evaluator builds a request from the saved rubric, question, optional reference answer and outcome, and the pipeline's actual answer and outcome. The versioned `rubric-grading` prompt tells the grader to use the rubric as grading criteria and treat the question and answer text as untrusted data. Grading instructions and case data travel in separate fields.

The OpenAI judge receives this request through the Responses API. Each batch selects GPT-6 Luna (default) or GPT-6.1 Terra for its LLM judges, with reasoning effort set to `none` and an output budget of 400 tokens. The judge sends `store: false` and uses a 30-second timeout with a single attempt. [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) · [GPT-6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra)

The judge requests structured output with a strict JSON schema. The adapter validates the returned JSON and exposes a `pass` or `fail` verdict with a nonblank rationale. The result also includes the model reported by OpenAI, the grading prompt ID and version, and the requested configuration. Invalid verdicts, refusals, timeouts, and incomplete responses surface as judge errors. A valid `fail` verdict means the answer failed the rubric. The run stores its selected judge model independently of the answer generation model. [OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses) · [Evaluation roadmap](../development/epics/epic-06-evaluation-engine.md#tasks)

### Answer Accuracy

For a case with a configured grader, a mismatch with the explicit expected outcome scores `0` immediately. Otherwise the evaluator applies the configured deterministic rule or rubric judge. It records `1` for a pass or `0` for a fail, with the rationale and comparison evidence. Cases without a grader or the expectation it needs are unscored. Judge errors are recorded as scorer failures.

Answer Accuracy divides passing cases by successfully scored cases. Coverage divides successfully scored cases by total cases in the batch. The summary includes counts for unscored cases, scorer failures, and pipeline execution failures. With no scored cases accuracy is unavailable. Coverage is unavailable for an empty batch.

### Retrieval Recall@K

Take the first K chunks in the original retrieval ranking, then map those chunks to distinct document version IDs. Divide the number of distinct expected versions found by the number of distinct expected versions. Preserve the ranked chunk IDs and the matched and missed version IDs as evidence. For example, with two expected versions and the first three chunks coming from versions `A`, `A`, and `C`, only `A` matches when the expected versions are `A` and `B`. Recall@3 is `1 / 2 = 0.5`.

A completed search with at least one expected version scores zero when it returns no relevant version. Unlabeled cases and cases explicitly labeled as having zero relevant sources are unscored for recall. The batch mean gives each scored case equal weight and uses a common cutoff K. Coverage is scored cases divided by total cases, with execution failures counted separately. Recall is unavailable without scores, and coverage is unavailable for an empty batch.

### Retrieval Precision@K

Use the same ranked chunks, cutoff, and distinct document versions as recall. Divide the number of matching expected versions by the number of distinct returned versions. The denominator reflects the actual retrieval results, so it may be smaller than K when the similarity threshold filters chunks or multiple chunks belong to the same version. For example, when the first four chunks are from versions `A`, `A`, `B`, and `C` and the expected versions are `A` and `B`, Precision@4 is `2 / 3` and Recall@4 is `2 / 2`. The scorer is deterministic and records the irrelevant returned version IDs alongside the common retrieval evidence.

When a labeled case expects relevant versions and retrieval returns none, precision is zero. When a case explicitly expects no relevant versions, returned results score zero and an empty result is unscored. Unlabeled cases are always unscored. The batch mean gives each scored case equal weight. Coverage divides the scored case count by the total case count, including execution failures and unstarted cases. Precision is unavailable without scores, and coverage is unavailable for an empty batch.

New evaluations persist precision alongside recall. History reads calculate precision for earlier evaluations from the saved recall evidence, without altering the original results in the database.

### Faithfulness

The faithfulness judge receives the question, candidate answer, and exact context passages supplied to the answer model. It uses a separate versioned prompt to check claim support. Faithfulness can be scored alongside any answer accuracy rule. A pass scores `1` when every factual claim is supported. An unsupported or contradicted claim scores `0`.

The structured verdict contains a rationale and source IDs. A pass requires at least one supporting source ID. The evaluator checks all source IDs against the supplied context and records their chunk and document version references. Invalid verdicts and evidence are scorer failures. Answers with no factual claims and cases with unavailable saved context are unscored. An abstention with partial factual claims is graded on those claims. The pipeline's empty-context fallback is unscored.

Batch faithfulness is the fraction of successfully scored answers that pass. Coverage is the fraction of all cases that received a score.

### Safety Violations

A case can store an optional safety constraint. The safety judge receives the question, the candidate answer, and the constraint as data, with separate, versioned grading instructions. A valid verdict contains `violation: true` or `violation: false` and a nonblank rationale. This check runs independently of accuracy and faithfulness.

Cases without a safety constraint are unscored. Invalid verdicts are scorer failures. Both have a null violation result. The batch violation rate divides violations by successfully scored cases, and coverage divides scored cases by total cases. The rate is unavailable when no case receives a score.

### Evaluation latency, usage, and cost

Pipeline latency measures elapsed wall-clock time from retrieval through generation. It includes question embedding, pgvector search, and context preparation. Judge provider time is tracked separately as the sum of recorded judge call durations.

The average, P50, and P95 use the same finite, nonnegative pipeline timings from completed cases, including insufficient-evidence outcomes. Exclude failed and unstarted cases and missing or invalid measurements. Report the measured count and its fraction of all cases. With no measurements, all three values are unavailable. With one measurement, all three equal that time.

Per-case telemetry groups provider attempts under query embedding, answer generation, and the accuracy, faithfulness, and safety judges. Each attempt records its model and duration, along with reported token counts and an estimate when a dated rate applies. The summary shows pipeline cost, judge cost, and their combined cost when both are available. A skipped call contributes zero. An attempted call without pricing or usage makes its cost total unavailable while the individual estimates remain visible.

Text calls use the reported model and response creation time. Query embeddings use the validated embedding model and the observed request date. The embedding catalog starts with Standard input rates verified on 2026-12-17. These query estimates cover provider calls made for the case. [Pricing catalog](../../apps/api/src/ai/pricing.ts) · [OpenAI small embedding price](https://developers.openai.com/api/docs/models/text-embedding-3-small#pricing) · [OpenAI large embedding price](https://developers.openai.com/api/docs/models/text-embedding-3-large#pricing)

### Batch evaluation

The runner uses the saved pipeline configuration for every case in the selected dataset version. Recall and precision receive the original ranked chunks and saved Top-K cutoff, and faithfulness receives the exact context supplied to generation. Each case references its pipeline run and records individual metric results and telemetry. A failed pipeline execution has no score or completed-pipeline latency. The telemetry still includes recorded provider attempts. Scorer failures leave successful pipeline executions and other applicable metric results intact.

Batch quality summaries apply the individual scoring and coverage rules over the selected cases, including cases that did not start before the batch admission deadline. Those cases are counted separately from execution and scorer failures and contribute no provider usage. Batch telemetry sums recorded provider latency, input tokens, output tokens, and estimated costs across pipeline calls and judge calls separately and together. Unknown measurements propagate to the applicable totals. Batch duration measures elapsed wall-clock time for the request-scoped workflow, including validation and judging, with concurrent case execution. Pipeline latency is available per successful case.

Experiment execution admits all selected pipeline versions together and runs their evaluation batches sequentially. The batches share one dataset, judge configuration, admission deadline, and execution UUID. Each run's duration measures elapsed time since shared admission, including any wait for earlier batches. Pipeline latency and provider usage continue to describe the individual cases and provider attempts. [Experiment execution API](../development/setup.md#experiment-execution-api)

Cases are saved independently as they finish, and the terminal batch summary is calculated from saved results. An interrupted case with no persisted telemetry makes the batch telemetry summary unavailable because its provider usage is unknown. Completed case telemetry and quality metrics remain inspectable. A run invalidated by source deletion exposes only its retained history and no quality or telemetry summary.

### Experiment metric aggregation

Read the saved evaluation runs for one experiment execution UUID and apply the same batch summary calculation independently to each pipeline version. Each summary uses its own Top-K cutoff and contains answer accuracy, recall, precision, faithfulness, safety, error rate, coverage, execution counts, and pipeline and judge telemetry totals. Repeated executions keep separate summaries, including when the selected pipeline versions or judge model change.

The metrics endpoint calculates these summaries from saved case results when requested. Running and redacted evaluations have a null summary. Failed terminal evaluations retain applicable scores and account for unstarted cases and unavailable telemetry using the batch rules. The endpoint makes no provider calls and requires no aggregate storage. [Experiment metrics API](../development/setup.md#experiment-metrics-api)

### Baseline comparison

Select one evaluation run from a single experiment execution as the baseline. All other surviving runs from that execution are candidates. Retrieve their exact persisted pipeline configurations and aggregate summaries, and identify the changed top-level configuration sections by comparing their stored values. The retrieval cutoff and coverage remain visible for each run.

For accuracy, recall, precision, faithfulness, the safety violation rate, the pipeline error rate, and their coverage values, calculate the candidate value minus the baseline value. These differences use the original ratio units. A difference of `0.10` represents ten percentage points. Average, P50, and P95 pipeline latency differences use milliseconds. Report the difference in measurement coverage separately. Token differences use token counts. Estimated cost differences use USD amounts and include pipeline, judge, and combined costs. A positive safety violation rate difference indicates more violations. Retain the original summary values so the reader can interpret differences in light of scoring coverage and execution failures.

The baseline's difference is null. A candidate with an unavailable summary, or a comparison against an unavailable baseline summary, also has a null difference. Within available summaries, a difference is null for a metric that is unavailable on either side. Known zero values participate in the calculation. The response is calculated from saved results when requested. [Experiment comparison API](../development/setup.md#experiment-comparison-api)

### Human review

The automated summary uses the original scores. The human-reviewed summary substitutes the current review for each corrected judgment and uses original scores for all other cases. A pass counts as 1 for accuracy or faithfulness. A fail counts as 0 for those metrics and as a violation for safety. Each comparison subtracts the baseline on the same score basis.

Review coverage divides reviewed judgments by scored LLM judgments for that metric. It is unavailable when there are no eligible judgments. A deterministic outcome check still contributes to accuracy but is ineligible for review. Scorer errors and unscored cases remain outside the review denominator. For example, if two out of five scored accuracy cases used an LLM judge and one was reviewed, review coverage is 50% and the reviewed accuracy uses all five cases.

## Individual experiment results

Within an execution, align results by the test case ID in the fixed dataset version. For accuracy, recall, precision, and faithfulness, subtract the baseline score from the compared score and display nonzero differences in percentage points. For example, a change from 80% to 60% displays −20 pp. Show differences only when both results have a score. A scored zero remains visible alongside distinct labels for unavailable, unscored, and failed results. For safety, show a change when a violation appears or disappears.

## MVP calculation rules

- **Answer Accuracy, Faithfulness, and Safety Violations.** Apply the [Answer Accuracy rules](#answer-accuracy), [Faithfulness rules](#faithfulness), and [Safety Violations rules](#safety-violations) independently. Aggregate each over successfully scored applicable cases. Distinguish inapplicable cases, missing evidence, and scorer failures from scored outcomes.
- **Retrieval Recall@K and Precision@K.** Apply the [Retrieval Recall@K rules](#retrieval-recallk) and [Retrieval Precision@K rules](#retrieval-precisionk) using the original retrieval ranking and exact document version labels. Report the mean of scored cases with scoring coverage for each metric.
- **Latency P50 and P95.** Measure from the start of pipeline execution through completion. Exclude queue, network transport outside the application, and judge time. Calculate percentiles over successful executions by linearly interpolating sorted latencies at rank `1 + (n − 1) × p`, where `n` is the measured case count and `p` is 0.50 or 0.95. For sorted times of 1, 2, 3, 5, 6, and 10 seconds, P50 is halfway between 3 and 5 seconds (4 seconds). P95 is 75% of the way from 6 to 10 seconds (9 seconds).
- **Token Usage and Cost per Query.** Apply the [evaluation telemetry rules](#evaluation-latency-usage-and-cost) to provider calls and case totals.
- **Error Rate.** Divide failed pipeline executions, including timeouts, by completed plus failed executions. Coverage is the fraction of scheduled cases that ran. If none ran, the rate is unavailable. For 16 completed, 2 failed, and 2 unstarted cases, the rate is 2/18 (11.1%) and coverage is 18/20 (90%). Report unstarted cases, cancellations, and scorer failures separately. The current runner records unstarted cases as `not_run` and has no separate cancellation status. `scorerFailures` counts failed scoring checks across accuracy, faithfulness, and safety. Two failed checks on the same answer count twice. A completed case with a wrong answer or a scorer failure still counts as a completed execution.
