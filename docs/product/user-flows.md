# User flows

## Configure and run a pipeline

1. In **Projects**, create a project or open an existing one. The screen also supports listing, updating, and deleting projects.
2. In **Knowledge Base**, upload documents to a knowledge base. Inspect ingestion status, document content, chunks, and metadata as they become available.
3. In **Pipeline Builder**, create a pipeline and select ingestion, chunking, embedding, retrieval, prompt, and generation settings. Process and index the source documents under the applicable settings. Duplicate or version pipelines to compare configurations.
4. In **Playground**, submit a question and inspect retrieved chunks, similarity scores, retrieval decisions, constructed context, the generated response, source citations, input and output token usage, estimated execution cost, latency, and the execution trace. Use the retrieval inspection interface to inspect semantic search independently of generation.

## Evaluate and compare

1. In **Evaluation Datasets**, create a dataset and add test cases with questions, expected answers or outcomes, relevant sources, and scoring methods. Use categories and tags to organize cases.
2. In **Experiments**, select one or more pipeline versions and a dataset version. Execute automated evaluations and compare aggregate metrics.
3. Open individual results to review evidence, context, and responses. Investigate failures, adjust pipeline configurations, and repeat the comparison using the same dataset. Export results as JSON or CSV when needed.

The initial interface prioritizes functionality, usability, and clear visibility into pipeline behavior. The [PRD](prd.md) owns scope and the [roadmap](../development/roadmap.md) owns delivery order.

## Example comparison

A developer uploads payment, shipping, and return policies to an e-commerce assistant project. These illustrative configurations span MVP and Phase 2 capabilities.

| Setting | Pipeline A | Pipeline B |
| --- | --- | --- |
| Chunking | Fixed size, 500 tokens | Fixed size, 800 tokens |
| Search | Semantic | Hybrid |
| Top-K | 5 | 10 |
| Reranking | Disabled | Enabled |

The developer runs both versions on the same dataset and uses answer accuracy, retrieval quality, faithfulness, latency, cost, and individual traces to explain the differences. Use the [experiment methodology](../evaluation/methodology.md) to isolate individual changes when testing a hypothesis.
