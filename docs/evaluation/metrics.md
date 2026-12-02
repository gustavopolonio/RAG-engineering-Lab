# Evaluation metrics

Evaluation is a core product capability. The catalog defines the dimensions specified for the platform. The [evaluation decision](../architecture/decisions/0003-evaluation-and-reporting.md) records which definitions and delivery placements need confirmation.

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

Support document-level or evidence-level relevance labels so strategies with different chunking configurations can be compared. The unit of matching and deduplication, handling of missing or empty inputs, and remaining scoring and reporting choices are open in the [evaluation decision](../architecture/decisions/0003-evaluation-and-reporting.md).
