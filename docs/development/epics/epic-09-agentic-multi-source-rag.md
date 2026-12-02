# E09 — Agentic and Multi-Source RAG

**Phase** 2 · Advanced RAG

**Completion status** Planned

## Objective

Enable controlled retrieval decisions across multiple sources and steps.

## Scope

Data source adapters, GitHub synchronization, query routing, multi-hop and corrective retrieval, Tool Calling, and traced agent runs. Graph RAG is optional future work if use cases justify it.

## Dependencies

[E05](epic-05-pipeline-configuration-playground.md), [E06](epic-06-evaluation-engine.md), [E07](epic-07-experiments-comparison.md). Use E08 strategies where applicable.

## Tasks

- [ ] **E09-01** Define a data source adapter contract.
- [ ] **E09-02** Integrate GitHub as a knowledge source.
- [ ] **E09-03** Implement incremental source synchronization.
- [ ] **E09-04** Implement query routing.
- [ ] **E09-05** Implement multi-hop retrieval.
- [ ] **E09-06** Implement retrieval through Tool Calling.
- [ ] **E09-07** Implement retrieval quality assessment.
- [ ] **E09-08** Implement corrective retrieval.
- [ ] **E09-09** Implement agent-controlled retrieval decisions.
- [ ] **E09-10** Implement maximum iteration limits.
- [ ] **E09-11** Implement token and cost budgets.
- [ ] **E09-12** Capture agent execution traces.
- [ ] **E09-13** Evaluate agentic pipelines against traditional RAG pipelines.

## Acceptance criteria

- GitHub is available through the data source adapter contract and supports incremental synchronization.
- Configurable pipelines can route queries, retrieve through tools across sources and steps, assess retrieval quality, and take corrective action.
- Agent-controlled runs enforce iteration, token, and cost limits and expose execution traces. Evaluation compares their measured behavior with traditional RAG.

## Expected deliverable

Users can configure pipelines that dynamically select knowledge sources and perform multiple retrieval steps.

[Back to the roadmap](../roadmap.md)
