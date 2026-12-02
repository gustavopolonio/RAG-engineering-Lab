# Evaluation metrics

Evaluation is a core product capability. All metrics in this catalog are required in the MVP under the [evaluation decision](../architecture/decisions/0003-evaluation-and-reporting.md).

| Metric | Definition |
| --- | --- |
| Answer Accuracy | Whether the generated answer satisfies the expected outcome |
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

## MVP calculation rules

- **Answer Accuracy, Faithfulness, and Safety Violations.** Record pass or fail for accuracy and faithfulness using the expected outcome and applicable rubric. Record a binary violation for cases with defined safety constraints. Aggregate each over successfully scored applicable cases. Distinguish inapplicable cases, missing evidence, and scorer failures from scored outcomes.
- **Retrieval Recall@K and Precision@K.** Take the first K ranked chunks and map them to distinct document versions. A relevant document counts once. Recall divides the number of relevant versions found by the number expected. Precision divides the same numerator by the number of distinct versions returned. With expected relevant versions and zero results, report zero for both. For a case explicitly labeled as having no relevant sources, recall is inapplicable and precision is zero if results are returned, otherwise inapplicable. Exclude unlabeled cases and report scoring coverage. Report the mean of applicable per-case scores.
- **Latency P50 and P95.** Measure from the start of pipeline execution through completion. Exclude queue, network transport outside the application, and judge time. Calculate percentiles over successful executions by linearly interpolating sorted latencies at rank `1 + (n − 1) × p`, where `n` is the count and `p` is 0.50 or 0.95. Report the count and an unavailable value when no execution succeeded.
- **Token Usage and Cost per Query.** Record available input and output token usage per provider call. Estimate pipeline cost from recorded usage and a dated price schedule for the provider and model. Report judge usage and cost separately. Mark unknown usage or prices as unavailable.
- **Error Rate.** Divide failed pipeline executions, including timeouts, by successful plus failed executions. Report cancellations and scorer failures separately. Include denominators and coverage in aggregate output.
