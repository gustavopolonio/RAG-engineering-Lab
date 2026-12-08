# E04 — Generation Engine

**Phase** 1 · MVP

**Completion status** Complete. The grounded answer API handles cited answers, insufficient evidence, generation telemetry, and bounded retries.

## Objective

Generate grounded answers from retrieved evidence using the OpenAI Responses API.

## Scope

Provider contracts, prompt templates, context construction and budgeting, generation, citation and fallback behavior, telemetry, and provider error handling.

## Dependencies

[E03](epic-03-retrieval-engine.md).

## Tasks

- [x] **E04-01** Define generation provider contracts.
- [x] **E04-02** Integrate OpenAI Responses API.
- [x] **E04-03** Implement prompt templates.
- [x] **E04-04** Implement context construction.
- [x] **E04-05** Implement context token budgeting.
- [x] **E04-06** Generate grounded responses.
- [x] **E04-07** Handle insufficient retrieved context.
- [x] **E04-08** Implement source citations.
- [x] **E04-09** Capture input and output token usage.
- [x] **E04-10** Calculate estimated execution costs.
- [x] **E04-11** Capture generation latency.
- [x] **E04-12** Implement error handling and retry policies.

E04-01 defines the provider request, citeable context, structured answer, and telemetry types independently of the OpenAI SDK. [Generation contract](../../architecture/rag-pipeline.md#initial-query)

E04-02 implements the provider using the OpenAI Responses API and a strict output schema. Mocked transport tests verify request configuration, source ID resolution, insufficient evidence, malformed output, refusals, incomplete responses, and provider failures. [OpenAI adapter tests](../../apps/api/src/modules/generation/openai-provider.test.ts)

E04-03 defines the versioned default grounded-answer instructions. The adapter test verifies that the instructions travel separately from the question and retrieved text. Pipeline-specific templates are planned in E05-08. [Generation prompt](../../architecture/rag-pipeline.md#initial-query)

E04-04 maps ranked chunks to citeable passages in memory. Tests verify request-local source IDs, retrieval order, verbatim text, citation metadata, and empty input. [Context builder tests](../../apps/api/src/modules/generation/context.test.ts)

E04-05 adds a configurable context budget with an initial default of 2,500 locally estimated tokens. Tests verify the exact cutoff, preservation of ranked order when a later passage could fit, oversized passages, and invalid budgets. [Context budgeting](../../architecture/rag-pipeline.md#initial-query)

E04-06 connects retrieval, budgeted context, and the default prompt to the OpenAI provider. HTTP and PostgreSQL integration tests with mocked OpenAI calls verified source selection, answer provenance, project isolation, and deletion during generation. [Grounded answer API](../setup.md#grounded-answer-api)

E04-07 returns insufficient evidence for empty context and skips the generation model call. Integration tests verify that both threshold filtering and the token budget can produce this fallback, and that the service preserves cited partial guidance while replacing uncited model text. [Generation integration tests](../../apps/api/src/modules/generation/generation.integration.ts)

E04-08 verifies the existing citation resolver through the answer endpoint. Tests confirm that it returns provenance only for cited passages and rejects cited IDs outside the model's budgeted input, including chunks that retrieval found and the budget excluded. [Generation integration tests](../../apps/api/src/modules/generation/generation.integration.ts)

E04-09 captures the Responses API's input and output token counts. Unit and HTTP integration tests verified valid usage, unavailable or malformed usage, and the absence of generation telemetry on the empty-context fallback. [Grounded answer API](../setup.md#grounded-answer-api)

E04-10 estimates the generation call's USD cost with dated Standard text rates for the reported model. Tests verified uncached input, cache reads and writes, output, unknown rates, and pricing version in the HTTP response. [Generation pricing](../../apps/api/src/modules/generation/pricing.ts)

E04-11 measures elapsed time around the Responses API call using a monotonic clock. Tests verified elapsed milliseconds, the HTTP telemetry field, and its absence when generation is skipped. [Grounded answer API](../setup.md#grounded-answer-api)

E04-12 classifies provider errors and retries recognized temporary throttling and overload once under the shared deadline. Tests verified retry limits, `Retry-After`, the shared timeout signal, nonretryable failures, and reuse of the same prepared context over HTTP. [Generation retry policy](../../architecture/rag-pipeline.md#initial-query)

## Acceptance criteria

- The generation provider builds a prompt with retrieved context within the configured token budget and returns a grounded answer with source citations.
- Insufficient context and external API failures follow defined behavior and retry policies.
- Generation records input and output token usage, estimated execution cost, and latency.

## Expected deliverable

Users can execute a complete RAG query and inspect the generated response and supporting evidence.

[Back to the roadmap](../roadmap.md)
