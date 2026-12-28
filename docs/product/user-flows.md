# User flows

## Configure and run a pipeline

1. In **Projects**, create a project or open an existing one. The screen also supports listing, updating, and deleting projects.
2. In **Knowledge Base**, upload documents to a knowledge base. Inspect ingestion status, document content, chunks, and metadata as they become available.
3. Open **Retrieval** in the knowledge base to publish or select an index and inspect ranked chunks and similarity scores for a question. Process source documents with different embedding or chunking settings before publishing an index for those settings.
4. Open **Pipelines**, create or select a pipeline, and choose a knowledge base and a published index. Review the index's embedding and chunking settings. Choose a generation model, top K, optional similarity cutoff, and optional custom prompt instructions. Publish a version and select earlier versions to review their saved configurations. Use **Duplicate version** to start a separate pipeline with the selected settings. [Builder controls](../development/setup.md#web-app)
5. In **Playground**, select a published version and run a question. Review the saved answer or insufficient-evidence outcome, its run ID, and the retrieved chunks ranked by their saved similarity scores. Follow a citation to the exact passage sent to the model. Review the saved generation usage, estimated cost, and latency. Use **Retrieval trace** to see the settings, match count, and recorded outcome of the search. [Playground controls](../development/setup.md#web-app)

## Evaluate and compare

1. In **Evaluation datasets**, create a dataset and publish a version with test questions, expected answers or outcomes, relevant sources, scoring methods, and optional safety constraints. Use categories and tags to organize cases. Select any published snapshot and use **Edit in new version** to revise its cases while preserving their stable identities. Use **Import JSON** to publish a new version from a validated file, such as the [DemoShop starter dataset](../evaluation/datasets/demoshop-v1.json).
2. In the dataset's **Evaluate** view, select a published pipeline version, judge model, and concurrency. Execute the dataset version and review its saved metrics, individual case results, and run history.
3. In **Experiments**, create or select an experiment and save a dataset version and pipeline versions. Run the comparison, select a saved execution, and choose a baseline run. Review configurations, quality scores, error rates, costs, and latency side by side. Check how many cases ran before comparing error rates. Starting the first evaluation fixes the dataset version for that experiment. Create another experiment to evaluate a different dataset version.
4. Select an execution in **Experiments** and compare each question across runs under **Individual test case results**. Change the baseline to see which scores improved or declined. Adjust pipeline configurations and repeat the comparison using the same dataset.
5. Select **Inspect** in a pipeline column to read the saved answer and follow its citations to the passages sent to the model. Expand **Retrieved chunks** to compare the full ranking with the model context. Check scoring explanations or execution failures in the same dialog. [Experiment case results](../development/setup.md#experiment-case-results-api)
6. Select **Export JSON** to save the comparison with individual results or **Export CSV** for one row per case and pipeline run. Both include the selected baseline. [Experiment export API](../development/setup.md#experiment-export-api)
7. When a judge's verdict is disputed, review the original rationale and evidence, record a corrected score or verdict with a reason, and inspect the effect on the experiment's aggregate metrics. [Planned human review](../development/epics/epic-07-experiments-comparison.md#tasks)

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
