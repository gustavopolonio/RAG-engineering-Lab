# E02 — Knowledge Base and Data Ingestion

**Phase** 1 · MVP

**Completion status** In progress. Project-scoped knowledge base management and TXT and Markdown upload requests are verified. Preserving original files is next.

## Objective

Make source documents ingestible, searchable through later retrieval work, and inspectable.

## Scope

Knowledge base management, initial TXT and Markdown ingestion, source preservation, chunk and embedding storage, status, deletion, and inspection screens. The PDF task remains conditional on the initial ingestion flow being stable. See [MVP sign-off question](../../product/prd.md#open-product-questions).

## Dependencies

[E01](epic-01-project-foundation.md).

## Tasks

- [x] **E02-01** Implement knowledge base management.
- [x] **E02-02** Implement TXT and Markdown uploads.
- [ ] **E02-03** Store original document content.
- [ ] **E02-04** Implement document validation.
- [ ] **E02-05** Implement text extraction and normalization.
- [ ] **E02-06** Implement token-aware fixed-size chunking.
- [ ] **E02-07** Support configurable chunk size and overlap.
- [ ] **E02-08** Generate document embeddings.
- [ ] **E02-09** Store chunks, embeddings, and metadata.
- [ ] **E02-10** Implement ingestion status tracking.
- [ ] **E02-11** Prevent accidental duplicate ingestion.
- [ ] **E02-12** Implement document deletion and cleanup.
- [ ] **E02-13** Create a knowledge base management interface.
- [ ] **E02-14** Create a document and chunk inspection interface.
- [ ] **E02-15** Add PDF support after the initial ingestion flow is stable.

The [knowledge base API](../setup.md#knowledge-base-api) creates, lists, renames, and deletes named collections within a project. PostgreSQL integration tests verified persistence, project boundaries, and cascade deletion with the parent project.

The [document upload API](../setup.md#document-upload-api) receives a single TXT or Markdown file and returns a receipt. PostgreSQL integration tests verified both formats, the size boundary, invalid requests, and knowledge base scoping. Durable file storage and content validation have their own tasks above.

## Acceptance criteria

- Users can manage knowledge bases and upload valid TXT and Markdown documents. Unsupported or invalid input receives a validation error.
- Original content is preserved. Token-aware fixed-size chunking honors configured size and overlap, and chunks, embeddings, and metadata are persisted.
- Users can inspect ingestion status and document and chunk data. Duplicate ingestion, deletion, and cleanup follow the [accepted data lifecycle rules](../../architecture/decisions/0002-versioning-and-data-lifecycle.md), including invalidation and removal of affected historical evidence.
- Ingestion honors request and upload limits, records interruptions, and supports an explicit retry under the [MVP runtime decision](../../architecture/decisions/0004-runtime-security-and-deployment.md).
- PDF support is added after the initial flow meets the stability criteria agreed for that task.

## Expected deliverable

Users can upload, process, index, and inspect knowledge documents.

[Back to the roadmap](../roadmap.md)
