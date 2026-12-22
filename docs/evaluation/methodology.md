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

Choose a baseline run within the experiment execution and compare the other runs against it. Interpret quality, coverage, cost, and configuration changes together using the [baseline comparison rules](metrics.md#baseline-comparison).

When human review is available, record human judgments and their reasons alongside automated judge results. Compare like-for-like score bases and report review coverage so readers can interpret the effect of human corrections. Follow the [human review reporting decision](../architecture/decisions/0003-evaluation-and-reporting.md#human-review-amendment).

The initial e-commerce dataset must contain at least 40 test cases, spanning normal queries, ambiguous queries, out-of-scope requests, and adversarial inputs. The [evaluation epic](../development/epics/epic-06-evaluation-engine.md) tracks dataset delivery.

The [DemoShop v1 dataset](datasets/demoshop-v1.json) contains 42 authored cases anchored to the six original [DemoShop source documents](../../poc/knowledge-base/).

| Category | Cases |
| --- | ---: |
| Normal | 26 |
| Ambiguous | 6 |
| Out-of-scope | 5 |
| Adversarial | 5 |

Questions cover payment, returns, shipping, warranty, product catalog, cancellation, boundary values, and questions requiring evidence across multiple documents. The dataset includes exact-match and outcome-match rules, rubrics, and safety constraints. Expected source labels refer to the original filenames at version 1. Import it into a dataset by selecting the knowledge base containing those uploaded documents. A successful import resolves the labels to document-version IDs.

The fixture provides reference expectations for experiments. Measured scores depend on the selected pipeline and judges. [Import instructions](../development/setup.md#evaluation-dataset-import-api)

Record actual measured results in [experiment records](../experiments/README.md) and explain relevant limitations. Never invent performance improvements or metrics for documentation or portfolio work.
