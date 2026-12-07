# E02 — Knowledge Base and Data Ingestion

**Phase** 1 · MVP

**Completion status** Complete. The initial ingestion flow has TXT and Markdown regression coverage and a live OpenAI smoke test with Markdown. PDF upload, extraction, ingestion, and inspection are verified with mocked OpenAI embeddings.

## Objective

Make source documents ingestible, searchable through later retrieval work, and inspectable.

## Scope

Knowledge base management, TXT and Markdown ingestion, PDF ingestion for files with selectable text, source preservation, chunk and embedding storage, status, deletion, and inspection screens.

## Dependencies

[E01](epic-01-project-foundation.md).

## Tasks

- [x] **E02-01** Implement knowledge base management.
- [x] **E02-02** Implement TXT and Markdown uploads.
- [x] **E02-03** Store original document content.
- [x] **E02-04** Implement document validation.
- [x] **E02-05** Implement text extraction and normalization.
- [x] **E02-06** Implement token-aware fixed-size chunking.
- [x] **E02-07** Support configurable chunk size and overlap.
- [x] **E02-08** Generate document embeddings.
- [x] **E02-09** Store chunks, embeddings, and metadata.
- [x] **E02-10** Implement ingestion status tracking.
- [x] **E02-11** Prevent accidental duplicate ingestion.
- [x] **E02-12** Implement document deletion and cleanup.
- [x] **E02-13** Create a knowledge base management interface.
- [x] **E02-14** Create a document and chunk inspection interface.
- [x] **E02-15** Add PDF support after the initial ingestion flow is stable.

The [knowledge base API](../setup.md#knowledge-base-api) manages named collections within a project. PostgreSQL integration tests verified persistence, project boundaries, cascade deletion for empty knowledge bases, and deletion protection while original files are present.

The upload API validates and stores a single source file and records its first version. PostgreSQL integration tests verified the upload constraints, exact byte preservation, and rollback when file storage fails. Rejected content leaves both the database and the storage directory unchanged. [Document upload API](../setup.md#document-upload-api)

Integration tests verified that [text extraction](../../architecture/rag-pipeline.md#ingestion) produces normalized TXT and Markdown from stored versions, preserves the original bytes, and respects project and knowledge base scoping.

Chunking tests verified default and custom token limits, zero and nonzero overlap, invalid settings, final partial windows, and UTF-8 boundaries. A PostgreSQL integration test verified both default and custom chunking from a stored version through the normalized text stage.

Embedding tests exercised the OpenAI SDK with a mocked transport. They verified batching, vector-to-chunk matching, invalid response rejection, and project scoping from a stored document version. On 2026-12-04 a live smoke test uploaded synthetic Markdown and ran the default OpenAI client through `embedDocumentVersion`. `text-embedding-3-small` returned two distinct 1,536-dimensional vectors and reported 16 input tokens. The test removed the disposable database and source file afterward.

PostgreSQL integration tests verified [chunk persistence](../../architecture/domain-model.md#implemented-document-persistence), vector round trips and cosine ordering, distinct chunking settings, reuse on retries, concurrent writes, and zero persisted chunks on an embedding failure.

Integration tests exercised the [ingestion status API](../setup.md#document-ingestion-api), a status read during embedding, interruption at an expired deadline, retry history, and rollback of the chunk inserts when the final `ready` update fails.

PostgreSQL integration tests verified [exact-byte upload deduplication](../setup.md#document-upload-api), independent ownership across knowledge bases, and concurrent uploads.

Integration tests verified [document deletion](../setup.md#document-deletion-api) at document and version scope, retained version records, removal of chunks and originals, interrupted ingestion, retryable file cleanup, and re-uploading deleted content.

Desktop and mobile Chrome checks exercised the [knowledge base workspace](../setup.md#web-app) against the API and PostgreSQL with mocked OpenAI embeddings. The checks covered creating and renaming collections, uploading and processing a document, duplicate handling, persisted status after reload, and removal of sources and empty collections.

Desktop and mobile Chrome checks verified original text, run selection, chunk paging, and adjacent overlap in the inspector. PostgreSQL integration tests verified original text fidelity, run-specific chunk selection, deterministic ordering, and project and deletion boundaries. See the [inspection API](../setup.md#document-inspection-api).

The initial flow met the PDF gate through the live Markdown ingestion smoke test, PostgreSQL regression tests for the initial formats, and browser checks. PDF integration tests verified unchanged original bytes, extraction in page order, matching inspector and embedding text, persisted chunks, and rejection of malformed, image-only, and over-limit PDFs. A Chrome smoke test verified PDF upload, processing, and inspection with a mocked OpenAI endpoint.

## Acceptance criteria

- Users can manage knowledge bases and upload valid TXT and Markdown documents and PDFs with selectable text. Unsupported or invalid input receives a validation error.
- Original content is preserved. Token-aware fixed-size chunking honors configured size and overlap, and chunks, embeddings, and metadata are persisted.
- Users can inspect ingestion status and document and chunk data. Duplicate ingestion, deletion, and cleanup follow the [accepted data lifecycle rules](../../architecture/decisions/0002-versioning-and-data-lifecycle.md), including invalidation and removal of affected historical evidence.
- Ingestion honors request and upload limits, records interruptions, and supports an explicit retry under the [MVP runtime decision](../../architecture/decisions/0004-runtime-security-and-deployment.md).
- PDF support is added after the initial flow meets the stability criteria agreed for that task.

## Expected deliverable

Users can upload, process, index, and inspect knowledge documents.

[Back to the roadmap](../roadmap.md)
