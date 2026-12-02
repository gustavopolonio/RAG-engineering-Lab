# E08 — Advanced Ingestion and Retrieval Strategies

**Phase** 2 · Advanced RAG

**Completion status** Planned

## Objective

Make advanced search, chunking, query, and context strategies available for comparison with the baseline.

## Scope

Configurable advanced strategies and measured comparisons. The [future query flow](../../architecture/rag-pipeline.md#advanced-query) names grounding validation with delivery placement still open.

## Dependencies

[E02](epic-02-knowledge-base-ingestion.md), [E03](epic-03-retrieval-engine.md), [E04](epic-04-generation-engine.md), [E05](epic-05-pipeline-configuration-playground.md), [E06](epic-06-evaluation-engine.md), [E07](epic-07-experiments-comparison.md).

## Tasks

- [ ] **E08-01** Implement recursive chunking.
- [ ] **E08-02** Implement semantic chunking.
- [ ] **E08-03** Implement keyword search using PostgreSQL Full Text Search.
- [ ] **E08-04** Implement hybrid search.
- [ ] **E08-05** Implement Reciprocal Rank Fusion (RRF).
- [ ] **E08-06** Implement reranking.
- [ ] **E08-07** Implement metadata filtering.
- [ ] **E08-08** Implement query rewriting.
- [ ] **E08-09** Implement query decomposition.
- [ ] **E08-10** Implement context compression.
- [ ] **E08-11** Evaluate each new strategy against the baseline.
- [ ] **E08-12** Compare quality, latency, and cost improvements.

### Proposed delivery placement

The bootstrap specifies this work. Placement in this epic needs owner confirmation.

- [ ] **E08-13** Implement optional grounding validation for the future query flow.

## Acceptance criteria

- Users can configure recursive and semantic chunking, PostgreSQL Full Text Search, and hybrid retrieval with RRF, reranking, and metadata filtering.
- Query rewriting, decomposition, and context compression are available as configurable stages.
- Each strategy is compared with the baseline and its measured quality, latency, and cost effects are documented.

## Expected deliverable

Users can experiment with advanced ingestion and retrieval strategies.

[Back to the roadmap](../roadmap.md)
