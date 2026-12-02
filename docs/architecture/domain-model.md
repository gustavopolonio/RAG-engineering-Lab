# Domain model

These are candidate entities and responsibilities. Design the persistence schema incrementally as each capability needs it.

| Entity | Responsibility |
| --- | --- |
| Project | Groups knowledge bases, pipelines, evaluation datasets, and experiments |
| Knowledge Base | Collects knowledge sources |
| Document | Stores source content and metadata |
| Document Version | Represents an immutable version of source content |
| Index | Represents documents processed under a particular ingestion configuration |
| Chunk | Represents a segment of a document version |
| Embedding | Stores a chunk's vector representation |
| Pipeline | Represents a configurable RAG pipeline |
| Pipeline Version | Stores an immutable pipeline configuration |
| Pipeline Run | Represents one pipeline execution |
| Evaluation Dataset | Groups evaluation test cases |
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
