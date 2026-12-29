# Domain model

These are candidate entities and responsibilities. Design the persistence schema incrementally as each capability needs it.

| Entity | Responsibility |
| --- | --- |
| Project | Groups knowledge bases, pipelines, evaluation datasets, and experiments |
| Knowledge Base | Collects knowledge sources |
| Document | Provides a stable identity for a source within a knowledge base |
| Document Version | Identifies an immutable source revision and records its metadata and storage key |
| Document Ingestion Run | Tracks one attempt to process a document version under specific settings |
| Index | Represents documents processed under a particular ingestion configuration |
| Chunk | Represents a segment of a document version |
| Embedding | Stores a chunk's vector representation |
| Pipeline | Represents a configurable RAG pipeline |
| Pipeline Version | Stores an immutable pipeline configuration |
| Pipeline Run | Represents one pipeline execution |
| Evaluation Dataset | Provides a stable identity for an evaluation suite within a project |
| Evaluation Dataset Version | Groups the test cases and expectations for a specific revision of a dataset |
| Test Case | Stores inputs, expected outcomes, and evaluation criteria |
| Experiment | Groups comparative evaluation executions |
| Evaluation Run | Represents the execution of a pipeline version against a dataset version |
| Evaluation Result | Stores the results of an individual test case |

## Data requirements

- Multiple pipelines may use the same source documents. Chunking configurations and embedding models can require separate indexes. Embedding models may have different vector dimensions.
- Changing retrieval-only parameters must allow reuse of compatible embeddings.
- Version pipeline configurations. Experiments reference immutable pipeline, dataset, and index versions so historical results remain reproducible as far as possible.
- Record model identifiers, prompt versions, and execution parameters. Preserve traceability from generated responses to retrieved chunks and original documents.

The accepted [data lifecycle decision](decisions/0002-versioning-and-data-lifecycle.md) defines version identity, index compatibility, duplicate detection, provenance, and what survives deletion. Choose the persistence representation incrementally within those rules.

## Implemented document persistence

PostgreSQL links `documents` to `knowledge_bases` and `document_versions` to `documents`. The version number is unique within each document. Each version records the original filename, format, byte size, and a generated UUID storage key. The local filesystem holds the exact uploaded bytes under that storage key. See the [upload API](../development/setup.md#document-upload-api) for configuration and the response contract.

The upload transaction checks the knowledge base again after parsing the request, then inserts both rows and writes the file before committing. A storage failure rolls back the rows. If the commit outcome is uncertain, the API keeps the file because a committed version may reference it. A process crash between the file write and database commit can leave an orphaned file.

`document_chunks` stores one embedded chunk per row. Its foreign key links to `document_versions` and cascades on version deletion. Each row stores its text, zero-based position, normalized byte and token offsets, token count, and pgvector `vector(1536)`. The document version, processing revision, embedding model, chunk size, and overlap identify a chunk set. A uniqueness constraint enforces one row per position in that set. [Document chunk migration](../../apps/api/drizzle/0003_create_document_chunks.sql)

`document_ingestion_runs` has one row per processing attempt. It links to a source document version and records the processing revision, embedding model, chunking settings, stage, status, start time, deadline, and finish time. Successful runs record the chunk count and whether a stored set was reused. Failed runs record a safe failure reason. Multiple attempts can reference the same chunk set. [Ingestion run migration](../../apps/api/drizzle/0004_create_document_ingestion_runs.sql)

`document_versions.content_hash` stores the SHA-256 digest of each version's original bytes. The initial upload also records its digest in `documents.upload_content_hash`, where PostgreSQL enforces uniqueness within the knowledge base. This lets the upload transaction reserve the digest before writing the file. [Upload deduplication migration](../../apps/api/drizzle/0005_deduplicate_document_uploads.sql)

Deleting a version sets `deleted_at`, removes all its chunk sets, and interrupts processing runs in a single transaction. Deleting version 1 also releases the initial upload's digest so the same bytes can be uploaded again. Historical run metadata remains. The API removes the private source file after the transaction and records `storage_cleaned_at`. A repeated delete resumes pending file cleanup and preserves the original deletion timestamp. [Soft-delete migration](../../apps/api/drizzle/0006_soft_delete_document_versions.sql)

## Implemented index persistence

An `index_versions` row belongs to one knowledge base and records the embedding model and dimensions. `index_version_members` links it to successful ingestion runs, each identifying an exact stored chunk set. The publication service accepts one ready run per document within the knowledge base and requires a single embedding model across the member runs. The current stored vectors all use 1,536 dimensions. Multiple indexes can reference the same run or chunk set. [Index migration](../../apps/api/drizzle/0007_create_index_versions.sql)

Publishing is transactional. A fingerprint of the member document versions and ingestion settings, model, and dimensions gives identical publications the same index version within a knowledge base, including when a retry reused a stored chunk set. A different selection or ingestion configuration creates a new version. When any member source is deleted, its version's tombstone makes the entire index unavailable while preserving the historical member references. A new index can use the remaining sources. [Versioning and data lifecycle decision](decisions/0002-versioning-and-data-lifecycle.md)

## Implemented pipeline persistence

`pipelines` stores a stable UUID, project ID, name, and creation and update timestamps. Renaming updates the timestamp and keeps the ID. Deleting a project cascades to its pipeline records. [Pipeline migration](../../apps/api/drizzle/0008_create_pipelines.sql) · [Pipeline API](../development/setup.md#pipeline-api)

`pipeline_versions` stores a UUID, its parent pipeline ID, a sequential version number unique within that pipeline, an immutable JSON configuration snapshot, and a creation timestamp. Publishing captures the selected index's embedding settings and the chunking settings of its member runs, plus the chosen retrieval settings, generation model, and prompt. The snapshot stores optional custom instructions alongside the app's grounded prompt. Omitted or fixed settings use server defaults. Pipeline renames leave these snapshots intact. Deleting a pipeline cascades to its versions. [Pipeline version migration](../../apps/api/drizzle/0009_create_pipeline_versions.sql)

Duplication writes a new pipeline and a copy of the selected configuration as its first version in one transaction. Both versions reference the same index. [Pipeline version API](../development/setup.md#pipeline-version-api)

Each newly published pipeline version references one searchable index version in the same project through `index_version_id`. An index version can be shared by multiple pipeline versions across pipelines in that project. Pipeline versions published before this relationship was added keep a null reference. If a source is later deleted, existing bindings stay in the pipeline history and the index becomes unavailable for retrieval. [Index binding migration](../../apps/api/drizzle/0010_bind_pipeline_versions_to_indexes.sql) · [Pipeline version API](../development/setup.md#pipeline-version-api)

`pipeline_runs` records one execution attempt per accepted request. Each attempt stores its UUID, exact pipeline and index version IDs, question, execution status, start, deadline, and finish times. A completed run stores `answered` or `insufficient_evidence` as its outcome. A failed run stores a safe error code. [Pipeline run migration](../../apps/api/drizzle/0011_create_pipeline_runs.sql)

`pipeline_run_stages` creates three rows per new run, keyed by run ID and stage. Retrieval stores ranked chunk and document version IDs with cosine similarity. Context stores the source IDs, provenance, and exact selected passages. Generation stores the returned answer, citations, and available provider telemetry. Each row tracks status, start and finish timestamps, and a reason code on failure or skip. [Stage migration](../../apps/api/drizzle/0012_create_pipeline_run_stages.sql)

Document version deletion clears saved questions and stage details and marks active runs failed for every affected index in the same transaction as the source tombstone. The run ID, version references, and stage and run statuses remain available in the database. Pipeline and project deletion remove their run history. [Versioning and data lifecycle decision](decisions/0002-versioning-and-data-lifecycle.md)

## Implemented evaluation dataset persistence

`evaluation_datasets` stores the suite's UUID, owning project ID, name, and creation and update timestamps. A rename keeps the UUID and updates the timestamp. Deleting a project cascades to its dataset records. [Evaluation dataset API](../development/setup.md#evaluation-dataset-api)

`evaluation_dataset_versions` stores an immutable version record with its own UUID, parent dataset ID, sequential version number, and creation timestamp. Publication locks the parent dataset while assigning the next number. PostgreSQL enforces unique version numbers within a dataset and cascades dataset deletion to its versions. [Evaluation dataset version API](../development/setup.md#evaluation-dataset-version-api)

`evaluation_test_cases` stores one question snapshot per row, with its dataset version ID, row UUID, stable case UUID, position, and optional expected outcome and reference answer. Publication assigns new case UUIDs and carries forward an existing UUID only when the selected base version contains that case. Each case UUID appears at most once per version. Publication saves the version and its ordered cases in one transaction. [Evaluation test case API](../development/setup.md#evaluation-test-case-api)

`evaluation_test_case_sources` links an exact test case record to each expected relevant document version. Its composite primary key prevents duplicate links. The `relevant_sources_labeled` flag on the case distinguishes an unlabeled case from a labeled case with zero links. Publication saves the flag and links with the case in the same transaction. Soft-deleted document versions retain their UUIDs in historical labels. [Evaluation test case API](../development/setup.md#evaluation-test-case-api)

Each case snapshot can carry a free-form category and a list of free-form tags. PostgreSQL stores the category as nullable text and tags as a text array that defaults to empty. [Evaluation test case API](../development/setup.md#evaluation-test-case-api)

`evaluation_test_cases.scoring_config` is nullable JSONB. It stores one configured answer grader, including the rule for deterministic scoring or the rubric for an LLM judge. Publication validates the method and its settings and saves them with the same case version as the question and expectations. [Evaluation test case API](../development/setup.md#evaluation-test-case-api)

The optional `evaluation_test_cases.safety_constraint` text field stores the rule for the independent safety check with the case snapshot. [Evaluation test case API](../development/setup.md#evaluation-test-case-api)

## Implemented evaluation run persistence

`evaluation_runs` stores one attempt against a specific pipeline, index, and dataset version within a project. It records the concurrency, retrieval cutoff, selected judge model, execution status, timestamps, and safe failure code. Migration 0022 initializes previous runs to GPT-6 Luna, the original judge model. The initial admission deadline remains ten minutes. An evaluation run expires thirteen minutes after request admission, allowing three additional minutes for active cases to finish. Migration 0026 adds nullable experiment and execution references for comparative runs.

`evaluation_results` stores one record per test case snapshot per evaluation run. The unique pair of run ID and test case ID prevents duplicate results for the same attempt. Result rows are created as pending within the same transaction as the run. Workers mark each case running, link its pipeline run when created, and commit the result independently. Each row stores its execution status, timestamps, failure code, generated response, metric scores and evidence, judge metadata, and provider telemetry. The structured payloads use PostgreSQL JSON, consistent with the pipeline stage payloads. The pipeline run reference links back to the full retrieval and context trace.

New evaluation results include Precision@K in their metrics JSON. For older results, the history service derives precision from saved recall evidence when reading the result. This requires no schema migration or backfill. [Retrieval Precision@K](../evaluation/metrics.md#retrieval-precisionk)

A completed batch can contain individual execution or scorer failures. A batch that reaches its admission deadline before starting all cases is marked failed, with the remaining cases marked `not_run`. Expired running batches are marked interrupted on history access or the next accepted batch in the project. Their completed results remain available; running case rows become execution failures and pending rows become `not_run`. Late writes require an active, unexpired parent run and are rejected after interruption. A repeated batch creates new run and result IDs.

Deleting a document version invalidates runs whose index contains the source or whose dataset labels reference it. In the same transaction as document deletion, affected runs receive a redaction timestamp, all stored generation, metrics, and telemetry are cleared, and unfinished cases are closed. Run and case identities and terminal statuses remain available. Run updates lock the parent row to serialize with redaction. Dataset, pipeline, index, and project deletion cascade to their evaluation runs and results. [Migration 0021](../../apps/api/drizzle/0021_create_evaluation_runs_and_results.sql) · [Batch evaluation and history API](../development/setup.md#batch-evaluation-api)

`evaluation_result_reviews` stores the current human verdict, reason, and update time for each reviewed metric. Its primary key combines `evaluation_result_id` and `metric`. The foreign key references `evaluation_results.id` with cascading deletion. Review writes lock the parent evaluation run to serialize with source deletion. Redaction deletes reviews in the same transaction that clears the original evidence. [Migration 0027](../../apps/api/drizzle/0027_create_evaluation_result_reviews.sql) · [Review API](../development/setup.md#evaluation-review-api)

## Implemented experiment persistence

`experiments` stores a UUID, owning project ID, name, optional description for the experiment's hypothesis, and creation and update timestamps. Updating the metadata preserves the experiment's identity. Deleting the project cascades to its experiments. All experiment API operations are scoped to the owning project. [Migration 0023](../../apps/api/drizzle/0023_create_experiments.sql) · [Experiment API](../development/setup.md#experiment-api)

`experiment_pipeline_versions` links experiments and immutable pipeline versions in a many-to-many relationship. The composite primary key prevents duplicate version selections within an experiment. Different versions of the same pipeline, and versions using different indexes, can participate in one experiment. The API validates project ownership, searchable indexes, and executable version configurations before replacing the selection in a transaction. The experiment row is locked during replacement, and selected version rows are protected from concurrent deletion. A successful replacement updates the experiment's timestamp. Deleting an experiment or pipeline version cascades to its association rows. Soft-deleting an indexed source retains the association, and future execution must revalidate availability. [Migration 0024](../../apps/api/drizzle/0024_create_experiment_pipeline_versions.sql) · [Experiment pipeline version API](../development/setup.md#experiment-pipeline-version-api)

`experiments.dataset_version_id` is a nullable foreign key to `evaluation_dataset_versions`. Multiple experiments may select the same immutable dataset version, and each experiment selects at most one. A draft may replace or clear the selection. The API checks project scope, the evaluation batch size, and availability of labeled sources before saving the selection. The foreign key prevents deletion of selected dataset versions, while project deletion cascades to experiments and datasets together. The nullable `dataset_version_locked_at` timestamp controls whether the selection can change. PostgreSQL requires a selected version whenever the lock is present. Existing experiments start with both fields null. The execution service sets the lock transactionally when admitting the first set of evaluation runs. [Migration 0025](../../apps/api/drizzle/0025_bind_experiments_to_dataset_versions.sql) · [Experiment dataset version API](../development/setup.md#experiment-dataset-version-api) · [Experiment dataset version decision](decisions/0002-versioning-and-data-lifecycle.md#experiment-dataset-version-amendment)

`evaluation_runs.experiment_id` links each comparative run to its experiment. `experiment_execution_id` groups the runs admitted together by one execution request, and a unique constraint prevents multiple runs of the same pipeline version within that execution. Both fields are null for standalone runs. Each run retains its exact pipeline, dataset, and index version references even if the experiment's pipeline selection changes. An admission transaction validates every selected version, creates all evaluation runs and pending result rows, and locks the dataset selection before provider calls. An execution shares one start time, expiration, judge model, and concurrency setting across its runs. The batches execute sequentially using the existing evaluation engine. Deleting an experiment cascades to its evaluation runs and case results. The linked pipeline runs follow the existing pipeline history lifecycle. [Migration 0026](../../apps/api/drizzle/0026_link_evaluation_runs_to_experiments.sql) · [Experiment execution API](../development/setup.md#experiment-execution-api)

The experiment metrics endpoint reads run metadata and stored case metrics and telemetry for a single execution. It reuses the individual evaluation summary calculation and preserves each run's coverage and availability status. Run rows are locked for the summary read to keep metadata and results consistent with concurrent completion and source redaction. No experiment-level aggregate table is required. [Experiment metric aggregation](../evaluation/metrics.md#experiment-metric-aggregation)

The shared run summary derives average pipeline latency and measurement coverage from the saved per-case telemetry of successful pipeline executions. No additional latency records are needed. [Evaluation latency](../evaluation/metrics.md#evaluation-latency-usage-and-cost)

The comparison endpoint reads the immutable configuration from each evaluation run's referenced pipeline version within the same summary transaction. The selected baseline is an evaluation run ID from that execution. Configuration section changes and signed metric differences are derived from the saved records on each request. [Baseline comparison](../evaluation/metrics.md#baseline-comparison)
