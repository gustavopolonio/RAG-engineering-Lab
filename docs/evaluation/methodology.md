# Evaluation and experimentation methodology

Treat each significant RAG optimization as an experiment.

1. Identify the problem.
2. Define a hypothesis.
3. Establish a baseline.
4. Select the metrics from the [metric catalog](metrics.md).
5. Implement the proposed improvement.
6. Run the baseline and the candidate against the same dataset version.
7. Compare results.
8. Analyze failures and regressions using individual cases and traces.
9. Document trade-offs.
10. Decide whether to adopt the change.

Change one variable at a time where possible. A sample hypothesis is that hybrid search will improve Retrieval Recall@5 relative to semantic retrieval while staying within agreed latency and cost limits.

Use immutable pipeline, dataset, and index version references. Record models, prompts, execution parameters, and scorer configurations so others can interpret and reproduce the comparison as far as possible. Compare candidates with the same scorer configuration. Report comparable coverage, record any experiment-specific success targets, and use the [metric evidence requirements](metrics.md#scoring-and-evidence) for individual results.

The initial e-commerce dataset must contain at least 40 test cases, spanning normal queries, ambiguous queries, out-of-scope requests, and adversarial inputs. The [evaluation epic](../development/epics/epic-06-evaluation-engine.md) tracks dataset delivery.

Record actual measured results in [experiment records](../experiments/README.md) and explain relevant limitations. Never invent performance improvements or metrics for documentation or portfolio work.
