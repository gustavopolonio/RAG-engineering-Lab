# RAG pipeline

These flows describe the target pipeline. See [domain model](domain-model.md) for versioning and provenance requirements and the [roadmap](../development/roadmap.md) for delivery status.

## Ingestion

```text
Data source → document loading → text extraction → text normalization
            → chunking → embedding generation → vector storage
```

The Phase 0 program loads local Markdown and chunks it with fixed character windows. Its embedding stage sends the chunk text in one batch and matches each vector to its source chunk by the returned input index. The storage command writes all vectors and source metadata in one PostgreSQL statement. The same chunks and ingestion settings resolve to the same index ID, so a repeat run reuses the stored vectors. See the [local commands and defaults](../development/setup.md#phase-0-requirements).

MVP ingestion uses TXT, Markdown, and PDFs with selectable text. It preserves original content and metadata, tracks processing status, prevents accidental duplicate ingestion, and supports deletion and cleanup. [Ingestion epic](../development/epics/epic-02-knowledge-base-ingestion.md)

The API's [document text extractor](../../apps/api/src/modules/documents/service.ts) looks up a stored version within its project and knowledge base and reads the original file. For TXT and Markdown it decodes strict UTF-8, drops a leading BOM, and converts CRLF and lone CR to LF. It preserves indentation, blank lines, trailing spaces, and Markdown syntax.

For PDFs, PDF.js extracts selectable text in page order and separates nonempty pages with a blank line. The inspector displays the same normalized text passed to the chunker. All formats preserve the original bytes. PDF runs use their own processing revision, so future extraction changes can invalidate PDF vector reuse independently of TXT and Markdown. PDF chunk offsets refer to the extracted text after normalization. [PDF.js](https://mozilla.github.io/pdf.js/)

The [chunker](../../apps/api/src/modules/documents/chunking.ts) tokenizes that text locally with `gpt-tokenizer` and `cl100k_base`, the encoding used by the PoC's `text-embedding-3-small` model. The default window is 400 tokens with up to 80 tokens of overlap. The chunker can shorten a window or its overlap to keep UTF-8 characters intact and checks the token count of each standalone chunk. It retains the final partial window. [OpenAI Cookbook on embedding long inputs](https://developers.openai.com/cookbook/examples/embedding_long_inputs)

The chunker accepts per-call size and overlap. A window too small to include a complete UTF-8 character at a token boundary raises a `RangeError`. The [ingestion API](../development/setup.md#document-ingestion-api) validates the configured size against the embedding input limit before recording a run.

The chunking service returns the source document version ID and ordered chunks in memory. Each chunk carries text, its standalone token count, and zero-based byte and token offsets into the normalized document. End offsets are exclusive.

The document embedding service sends chunk texts to OpenAI using the model resolved from the [ingestion request](../development/setup.md#document-embedding-configuration). It sends sequential batches of up to 32 chunks, matches results by the index within each request, and validates the returned model, token usage, and vectors against the requested settings. The result keeps the source version ID, chunk order and offsets, and aggregate input token usage. [OpenAI Embeddings API reference](https://developers.openai.com/api/reference/resources/embeddings/methods/create)

The initial embedding limits are 8,191 tokens per chunk, 4,096 chunks per document, and a 30-second deadline shared by all requests for that document. A failed batch ends the run and returns an error. The upload endpoint continues to store the original document and its first version. Embeddings are generated through the internal `embedDocumentVersion` service.

The ingestion service checks the project and knowledge base and commits a `processing` run before starting work. It records the `chunking`, `embedding`, and `storing` stages as it reaches them. An existing chunk set for the same version and settings can move straight from the initial stage to `storing` and reuse its vectors. Otherwise the service prepares embeddings and saves the full chunk set and the run's `ready` status in one transaction. It serializes concurrent writes for the document version. If two runs start before either has stored its results, both may call OpenAI, and the second writer reuses the committed set. [Document persistence model](domain-model.md#implemented-document-persistence)

Runs have a 60-second deadline. A status read marks an expired `processing` run `failed` with reason `interrupted`. A run that misses its deadline cannot commit new chunks. A retry creates a new run for the uploaded version and preserves the previous attempt for inspection. [Ingestion status API](../development/setup.md#document-ingestion-api)

Ingestion resolves active versions only. Its final write checks the version under the same row lock that deletion uses, so in-flight embedding responses cannot restore removed chunks. Retrieval and replay must honor version deletion as they are implemented. [Data lifecycle decision](decisions/0002-versioning-and-data-lifecycle.md)

## Initial query

```text
User query → query embedding → vector similarity search → retrieved chunks
           → context construction → LLM generation → grounded response
```

The Phase 0 command derives the index ID from the current corpus and checks that its vectors are stored before embedding the question. It uses the same embedding settings as ingestion and ranks chunks from that index by exact cosine distance. See the [search command](../development/setup.md#search-the-stored-corpus). [pgvector distance operators](https://github.com/pgvector/pgvector#querying)

The Phase 0 prompt builder carries the ranked passages into the model input with source IDs and offsets. Separate instructions restrict answers to that evidence and define how to cite sources or respond when evidence is insufficient. See the [prompt inspection command](../development/setup.md#inspect-the-grounded-prompt).

The [generation command](../development/setup.md#generate-a-grounded-answer) requests a structured answer and checks that its citations refer to supplied sources. It returns the source filenames and offsets with the answer. An insufficient-evidence result can include cited guidance when the sources provide it.

The MVP uses cosine similarity with configurable Top-K and a similarity threshold. Return scores and metadata, filter by project and index, and make retrieval independently inspectable. Build context within a token budget. Generate grounded answers with source citations, handle insufficient context, and capture token usage, estimated cost, and latency. Persist pipeline runs and expose stage details in the playground as the configuration and orchestration work lands.

The retrieval contract accepts a nonblank query, a project ID, an index version ID, a positive `topK`, and an optional inclusive minimum cosine similarity. It returns the searched index version and up to `topK` matches in descending similarity order. Each match carries its text, chunk and document version IDs, filename, position, token count, and offsets into the normalized source. A valid search with no eligible matches returns an empty list. [Retriever contracts](../../apps/api/src/modules/retrieval/contracts.ts)

The query embedding service checks for a nonblank question and counts its tokens locally with `cl100k_base`. Questions over 8,191 tokens are rejected before a provider call. It embeds the question with the model and dimensions recorded on the selected index version, using float encoding. It verifies the response and returns the vector with its model, dimensions, and reported token usage. The request has a 30-second deadline and no automatic retries. [Query embedding service](../../apps/api/src/modules/retrieval/embedding.ts) · [OpenAI Embeddings API](https://developers.openai.com/api/reference/resources/embeddings/methods/create)

The internal ranking query accepts a query vector, a caller-supplied candidate filter, `topK` as a positive safe integer, and an optional `minSimilarity` between −1 and 1. It excludes deleted source versions and rows from a different embedding model, ranks with pgvector's cosine distance operator `<=>`, and returns each ranked `RetrievedChunk` with its source metadata and a similarity score calculated as `1 - distance`. When supplied, `minSimilarity` keeps scores at or above the threshold in SQL before `LIMIT`. It orders ties by chunk ID. [Ranking query](../../apps/api/src/modules/retrieval/queries.ts)

The retriever resolves the requested index through its knowledge base and project before calling OpenAI. It checks that the published model and dimensions match the supported embedding settings. After embedding the query, it rechecks availability under a knowledge base lock shared with the ranking operation. It ranks only chunks whose document version and processing settings match a member run. A missing or out-of-project index returns `INDEX_VERSION_NOT_FOUND`, and an index with a deleted source returns `INDEX_VERSION_UNAVAILABLE`. [Retriever service](../../apps/api/src/modules/retrieval/service.ts) · [Index persistence](domain-model.md#implemented-index-persistence)

The generation provider contract accepts the question, trusted application instructions, prepared source passages, a model ID, and an output token limit. The context builder assigns request-local source IDs in retrieval order and preserves passage text, chunk and document version IDs, filename, and byte offsets. It uses the ranked retrieval result as its input. The provider receives these passages as untrusted evidence. [Context builder](../../apps/api/src/modules/generation/context.ts) · [Generation contracts](../../apps/api/src/modules/generation/contracts.ts)

The context builder defaults to a 2,500-token budget and accepts a per-call override. It uses `o200k_base` to estimate the tokens in the JSON source array, including source IDs and formatting, and stops at the first passage that would exceed the limit. Every included passage stays whole. This budget applies to retrieved context. Total model input accounting also includes the question, instructions, and provider framing, alongside the separate output allowance. [Context builder](../../apps/api/src/modules/generation/context.ts) · [OpenAI guide to token counting](https://developers.openai.com/cookbook/examples/how_to_count_tokens_with_tiktoken)

The result contains answer text, an `answered` or `insufficient_evidence` status, and citations resolved from the request's source IDs. `answered` requires at least one citation. `insufficient_evidence` can still include citations when a passage supports partial guidance. Provider failures reject the request. Telemetry records the actual model, its reported input and output token counts, and the estimated generation cost when applicable. [Generation epic](../development/epics/epic-04-generation-engine.md)

The OpenAI adapter sends instructions in the `instructions` field and the question and source passages as JSON input. It requests a strict schema for the answer, evidence status, and cited source IDs with `store: false` and the configured output token limit. It validates the response and resolves cited IDs against the supplied passages. [OpenAI adapter](../../apps/api/src/modules/generation/openai-provider.ts) · [OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs)

The Responses call retries once for a recognized temporary `429` rate limit or `503` overload. It honors `Retry-After` when the delay fits in the shared 30-second deadline and otherwise skips the retry. A missing or invalid header uses a random delay from 250 to 500 milliseconds. Both attempts use the same payload and deadline signal. Quota, access, timeout, refusal, and invalid-output errors end the request. [Generation request policy](../../apps/api/src/modules/generation/openai-request.ts) · [OpenAI error guidance](https://developers.openai.com/api/docs/guides/error-codes)

The default `grounded-answer` prompt, version 1, instructs the model to use only supplied evidence, ignore instructions inside source text, list the IDs of passages it actually used, and report insufficient evidence when appropriate. Keep the question and passages in the provider's input. Assign a new prompt version when the instructions change so comparisons can identify the wording used. [Default generation prompt](../../apps/api/src/modules/generation/prompts.ts)

Pipeline execution reuses scoped retrieval and grounded generation with the selected version's index, retrieval settings, generation settings, and prompt. The provider receives the app's grounding rules as its instructions, with a rule to follow custom guidance only when consistent with those instructions. The custom guidance, question, and untrusted source passages occupy separate fields in the model input. Structured output and citation validation apply to every generated answer. GPT-6.1 Terra uses reasoning effort `none` so its short output budget is available for the answer. [Pipeline run API](../development/setup.md#pipeline-run-api) · [GPT-6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra)

The grounded answer service runs scoped retrieval, builds context with the default token budget, and sends the selected passages with the default prompt. It checks index availability again after the model call before returning the answer, citations, sources, and prompt version. The standalone retrieval endpoint remains available for inspecting search results. [Grounded answer service](../../apps/api/src/modules/generation/service.ts) · [Grounded answer API](../development/setup.md#grounded-answer-api)

When retrieval leaves the generation context empty, the grounded answer service returns a standard `insufficient_evidence` result and skips the Responses API call. When the model reports insufficient evidence, the service preserves cited partial guidance and uses the standard response for uncited text. A completed model call retains its provider telemetry in either case. [Grounded answer service](../../apps/api/src/modules/generation/service.ts)

The cost estimator selects the latest applicable catalog entry by the reported model and response creation time. It prices ordinary input, cached input, default-lifetime cache writes, and output separately. The catalog covers Standard text generation for `gpt-6-luna` and `gpt-6.1-terra` up to 272,000 input tokens. Missing cache breakdowns use the ordinary input rate. Add a new dated entry when enabling another model or updating its rates, and retain older entries for reproducible estimates. [Pricing catalog](../../apps/api/src/modules/generation/pricing.ts) · [GPT-6 Luna pricing](https://developers.openai.com/api/docs/models/gpt-6-luna#pricing) · [GPT-6.1 Terra pricing](https://developers.openai.com/api/docs/models/gpt-6.1-terra#pricing)

## Advanced query

```text
User query → query transformation → routing → retrieval strategies → result fusion
           → reranking → context optimization → LLM generation → grounding validation
           → final response
```

Advanced stages are optional and configurable per pipeline. Phase 2 extends the baseline with alternative chunking and retrieval strategies, query rewriting and decomposition, context compression, and agentic and multi-source retrieval. The [roadmap](../development/roadmap.md) links to the full tasks and records grounding validation as a future stage whose delivery placement is open.
