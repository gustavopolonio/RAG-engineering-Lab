# ADR-0002 — Versioning and data lifecycle

**Status** Accepted on 2026-12-02 under authority delegated by the owner.

## Context

Experiments need immutable pipeline, dataset, and index versions and traceable source evidence. Document deletion and cleanup are also required. Embedding reuse, duplicate detection, source changes, deletion, and future synchronization all depend on how objects are identified.

## Decision

### Version identity and reuse

- Give documents, pipelines, and evaluation datasets stable identities and immutable revisions. Create a new revision when content, execution-relevant metadata or configuration, or evaluation cases change. A run stores the exact pipeline, dataset when applicable, and index versions it used.
- A published index version identifies the source document versions and ingestion settings used to build it, including extraction, normalization, chunking, embedding model, and vector dimensions. Reuse a ready index when these inputs match. Retrieval parameter changes alone reuse the index. Changing an index input requires a new index version. A rebuild used for replay receives its own version identity.
- Detect exact-byte reuploads within a knowledge base using a scoped content digest. An accidental repeat returns the existing document. An intentional replacement goes through an explicit document update. Documents in separate knowledge bases have independent ownership and lifecycles.
- Preserve provenance from a citation or retrieved chunk to its document version. Use document-version IDs for MVP relevance labels so different chunking configurations can be compared. When evidence needs a finer reference, anchor it to a span in versioned source text.

### Deletion and replay

- Document deletion soft-deletes its versions and purges managed source files, chunks, embeddings, and stored artifacts that contain or derive from the deleted evidence. Keep the document and version records as deletion history. Use recorded provenance to identify affected artifacts, including contexts, responses, evaluation evidence, and affected aggregate results.
- Mark affected historical index versions and comparisons unavailable for replay or inspection where their data was removed. Keep minimal non-content history, such as run identifiers and availability status, while the project remains. Preserve the original version references. Process the remaining documents into a new index version when needed.
- Project deletion removes its managed data and run history. The application controls its own records and files. Previously downloaded exports and any approved third-party copies require their own deletion procedures.

## Alternatives and consequences

Managed content deletion takes priority over full replayability. Minimal history can explain why a version is unavailable. Index reuse avoids unnecessary embedding calls when only retrieval parameters change.

## Implementation choices

Choose storage keys, version representations, and deletion recovery mechanics when the schema is designed. Verify that partial failures cannot leave deleted evidence accessible through indexes, reports, or traces.

## Experiment dataset version amendment

**Status** Accepted by the owner on 2026-12-20.

An experiment uses a single immutable dataset version for every pipeline comparison. Users can select, replace, or clear the dataset version during configuration. Admission of the first evaluation run permanently fixes the experiment's dataset version, including when the run later fails or is interrupted. Comparing against a different dataset version requires a new experiment. Subsequent pipeline versions can be compared against the same fixed dataset.

Persist the selection and its lock timestamp on the experiment so the rule also survives deletion of individual evaluation runs. The dataset version foreign key protects referenced versions from deletion until the draft selection is cleared or the experiment is deleted. Project deletion cascades to experiments and datasets together. [Experiment dataset version API](../../development/setup.md#experiment-dataset-version-api)
