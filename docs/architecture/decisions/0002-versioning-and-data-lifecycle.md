# ADR-0002 — Versioning and data lifecycle

**Status** Proposed

## Context

Experiments need immutable pipeline, dataset, and index versions and traceable source evidence. Document deletion and cleanup are also required. Embedding reuse, duplicate detection, source changes, deletion, and future synchronization all depend on how objects are identified.

## Proposal

Distinguish source versions from processed index versions. Have runs resolve concrete versions and preserve source provenance. Evaluate compatibility using source versions, ingestion and chunking settings, embedding model, and vector dimensions. Allow index reuse for compatible retrieval-only changes. Define provenance and lifecycle rules before finalizing the schema.

## Alternatives and consequences

Retaining historical evidence supports inspection and replay, while purging content supports deletion and data protection. A tombstone can preserve limited run history when policy permits, with reduced replayability. The owner needs to decide which records and evidence survive deletion.

## Approval and open questions

- Approve the version and compatibility boundaries. Choose how dataset and index versions are represented and what triggers a new version or reindex.
- Define duplicate-upload identity and cleanup rules, including shared sources, indexes, and chunks.
- Decide retention and deletion behavior for project and document deletion, historical evidence, and prior exports. Specify expected behavior for replay when data is unavailable.
- Define stable document or evidence identifiers for evaluation labels and citations across chunking changes.
