# Local development setup

## Current state

The Phase 0 terminal program loads Markdown, chunks it, generates OpenAI embeddings, and stores and searches them in local PostgreSQL with pgvector. It can print the retrieved prompt and return a cited response. Live generation was verified on the DemoShop corpus.

## Phase 0 requirements

Run the Markdown loader and chunker from the repository root. The command uses built-in TypeScript execution, enabled by default on the Node.js 22 line starting at 22.18.0, and was verified on Node.js 22.21.1. [Node.js TypeScript documentation](https://nodejs.org/download/release/v22.21.1/docs/api/typescript.html#type-stripping)

```sh
node poc/index.mts
```

The loader reads regular UTF-8 Markdown files directly inside [poc/knowledge-base](../../poc/knowledge-base/) in filename order and preserves the original filenames and text. The chunker defaults to 400 Unicode code points with 80 code points of overlap. Each chunk carries zero-based source offsets with an exclusive end. A partial final chunk is preserved. The command prints the document and chunk counts, chunking settings, and source ranges. Loading and chunking require only Node.js and the local files.

Install the proof of concept's dependencies and run its strict TypeScript check from the repository root.

```sh
pnpm --dir poc --ignore-workspace install --frozen-lockfile
pnpm --dir poc --ignore-workspace run typecheck
```

The [local TypeScript configuration](../../poc/tsconfig.json) loads the Node.js 22 type declarations so the editor and compiler can resolve Node globals and built-in modules.

### Generate embeddings

With `OPENAI_API_KEY` set in your local environment, run the embedding stage from the repository root.

```sh
node poc/index.mts --embed
```

To load `OPENAI_API_KEY` from the ignored file `poc/.env`, use the command that matches your working directory.

| Working directory | Command |
| --- | --- |
| Repository root | `node --env-file=poc/.env poc/index.mts --embed` |
| Inside `poc/` | `node --env-file=.env index.mts --embed` |

The embedding stage sends all DemoShop chunks in one request using `text-embedding-3-small` at 1,536 dimensions. The terminal summary reports how many embeddings were returned, the model, dimensions, and input tokens. The six fixtures should yield 18 embeddings. [OpenAI Embeddings API reference](https://developers.openai.com/api/reference/resources/embeddings/methods/create)

### Store embeddings in pgvector

For the bundled local database, add these settings to the ignored `poc/.env`. Use the same locally generated hexadecimal password for both entries and keep your existing `OPENAI_API_KEY` in the file.

```dotenv
POC_POSTGRES_PASSWORD=replace_with_local_password
DATABASE_URL=postgresql://rag_lab:replace_with_local_password@127.0.0.1:5434/rag_lab
```

From the repository root, start PostgreSQL 17 with pgvector and write the DemoShop corpus.

```sh
docker compose --env-file poc/.env -f poc/compose.yaml up -d --wait
node --env-file=poc/.env poc/index.mts --store
```

The database listens on loopback port 5434. Its named Docker volume retains the vectors across container restarts. The [initial SQL migration](../../poc/migrations/001_create_chunk_embeddings.sql) runs when the volume is first initialized. To use a separate PostgreSQL instance with pgvector available, apply the same SQL migration there and point `DATABASE_URL` to that database.

The command reports an index ID, inserted and reused chunk counts, and input token usage. The first complete DemoShop write inserts 18 rows in one statement. Rerunning with the same chunk text, source ranges, and settings reuses that index without an embedding API request. A changed chunk or setting produces a new index ID and leaves prior versions available.

Inspect the number and dimensions of the vectors per index.

```sh
docker compose --env-file poc/.env -f poc/compose.yaml exec -T postgres \
  psql -U rag_lab -d rag_lab -c \
  'SELECT index_id, count(*) AS chunks, min(vector_dims(embedding)) AS dimensions FROM poc_chunk_embeddings GROUP BY index_id;'
```

### Search the stored corpus

With the local database running, the current corpus stored, and the API key available in `poc/.env`, run this from the repository root.

```sh
node --env-file=poc/.env poc/index.mts --search "How long until I get my money back?"
```

The source of the index ID is the current local corpus and its ingestion settings. If you edited the corpus, run `--store` to save that version before searching it. The search embeds one question and returns up to five matches sorted by ascending cosine distance. Each match includes the original passage, filename, and offsets. [pgvector search documentation](https://github.com/pgvector/pgvector#querying)

### Inspect the grounded prompt

With the same database and API key configuration used for search, run this command from the repository root.

```sh
node --env-file=poc/.env poc/index.mts --prompt "How long until I get my money back?"
```

The command embeds the question and prints the index ID and constructed prompt. The prompt's `instructions` tell the model to treat sources as evidence, cite the provided source IDs, and say when the available evidence is insufficient. Its `input` contains the question and up to five passages in retrieval order, with IDs such as `S1`, filenames, offsets, and original text.

### Generate a grounded answer

The project key needs access to Embeddings and **Responses Write** (`api.responses.write`). If the project restricts model access, allow `gpt-6-luna` under project model usage. [OpenAI project API key settings](https://help.openai.com/en/articles/9186755-managing-projects-in-the-api-platform) · [GPT-6 Luna model](https://developers.openai.com/api/docs/models/gpt-6-luna)

With the local database running and the corpus stored, run this from the repository root.

```sh
node --env-file=poc/.env poc/index.mts --ask "How long until I get my money back?"
```

The command retrieves up to five passages and sends the grounded prompt to the Responses API. It reports an answer status, the answer, source citations with filenames and offsets, and the model used. A supported answer requires at least one valid source citation. The insufficient-evidence status indicates that the retrieved passages could not resolve the question. [OpenAI Structured Outputs guide](https://developers.openai.com/api/docs/guides/structured-outputs)

## Phase 1 requirements

The private [root package manifest](../../package.json) pins pnpm 10.20.0. The [workspace manifest](../../pnpm-workspace.yaml) picks up applications in `apps/*` and shared packages in `packages/*`. Install workspace dependencies from the repository root with `pnpm install --frozen-lockfile`. The terminal proof of concept remains a standalone package in `poc/` with its own lockfile.

The [project foundation](epics/epic-01-project-foundation.md) introduces pnpm workspaces, Docker Compose, the web and API applications, Drizzle migrations, environment validation, and the lint, format, and test toolchain. Document supported versions, required settings and safe examples, database initialization, and verified commands for startup, tests, linting, and type checking as each becomes available. See the [technology stack](../architecture/tech-stack.md) for planned components.

Local services use loopback access by default. The [runtime decision](../architecture/decisions/0004-runtime-security-and-deployment.md) defines the data, execution, and access boundaries.

### Start the full stack

With Docker running and the root `.env` configured from [`.env.example`](../../.env.example), run `pnpm dev` from the repository root. It starts PostgreSQL, applies pending migrations, and starts Express and Next.js together. Open `http://127.0.0.1:3000` to use the workspace. The API listens on `http://127.0.0.1:3001` by default. Press Ctrl+C to stop both apps. The PostgreSQL container stays running.

### Web app

Run `pnpm --filter @rag-lab/web dev` and open `http://127.0.0.1:3000`. The production build is `pnpm --filter @rag-lab/web build`. If Turbopack's worker port is unavailable in a restricted environment, use `pnpm --filter @rag-lab/web build --webpack`.

Start PostgreSQL, apply the app migrations, and start the Express API to use the knowledge base workspace. The browser calls `/api/projects` on the web origin, which Next.js forwards to the API on `http://127.0.0.1:3001`. Set `RAG_LAB_API_URL` in the web process environment before starting development or building if the API uses a different port.

The sidebar links to every section of the current project. Select the project card at the top to open **Projects**, where you can create, rename, delete, or switch projects. The browser remembers the last project you opened. Selections such as the knowledge base or the pipeline stay in the address, so a reload opens the same item.

In **Knowledge bases**, create, rename, or delete a knowledge base, then upload a TXT file, Markdown file, or PDF with selectable text. Select **Process** to generate and store embeddings. Server-Sent Events refresh the source list when it changes, and the screen provides a retry on failure. Use **Remove** on a source version to delete its file and chunks. Pending file cleanups remain visible so they can be retried. The API needs an OpenAI key to process new source files, and it rejects the deletion of a project or knowledge base that still contains files.

Select a file in the list to open its details beside it. **Runs and chunks** shows recent ingestion runs. For a ready run, select a chunk to see its text, token count, and byte range in the normalized document. The details show the overlap with the preceding chunk when both are on the current page. **Original text** shows the TXT or Markdown text or the extracted PDF text.

Open **Retrieval** and choose a knowledge base with processed sources. Select **Publish new index** to choose one ready run per source, or skip sources you want to leave out. Publication selects the resulting index. Switch index versions to compare runs while keeping the question and search settings. The **Search** view shows the sources and chunking options of the selected index, and **Index versions** lists every published index. **Search chunks** shows ranked passages, cosine similarity, and source offsets.

Open **Pipelines**, then select **New pipeline** or choose an existing pipeline. In **New version**, select a knowledge base and one of its searchable indexes. The panel beside the form shows the embedding model and chunking settings inherited from that index. Choose the generation model and retrieval settings, add custom prompt instructions if needed, and publish. **Versions** lists the immutable configuration snapshots and shows what changed from the previous version. [Pipeline version API](#pipeline-version-api)

To duplicate a pipeline, select the source version under **Versions**, choose **Duplicate**, and enter the new pipeline's name. The page opens the new pipeline with the selected configuration saved as Version 1.

Open **Playground**, or select **Try in Playground** on a pipeline version. Choose a version with a published index, enter a question, and select **Run pipeline**. The result shows the saved answer or insufficient-evidence outcome and the run ID. Select a citation such as **S1** to jump to its passage in **Sent to model**. If a request fails, the form keeps the question so you can retry. [Pipeline run API](#pipeline-run-api)

**All retrieved** loads the run's saved ranking and similarity scores. Expand **Identifiers** on a result to see the document version and chunk IDs.

**Sent to model** shows the saved passages in the order sent to the generation model, with their source labels and byte offsets. The context may contain fewer passages than retrieval because it has a token budget.

The metrics below the answer show the elapsed time from the saved run's start to finish and the provider latency, input tokens, output tokens, and estimated cost for generation. The generation metrics cover the answer model. Missing measurements display as unavailable, and a skipped generation shows only the run duration.

**Retrieval trace** shows the index version, cosine similarity, Top K, minimum similarity, and the number of chunks returned before context selection. A completed search with no matches reports zero. If a saved run fails, the trace still shows the recorded retrieval status and reason. [Pipeline run API](#pipeline-run-api)

Open **Evaluation datasets**, choose **New dataset**, and name it. Create the first version, add cases, and enter questions with optional reference answers and expected outcomes. Select a deterministic exact match or outcome match, or provide a rubric for LLM judgment. Choose relevant document versions from the project's knowledge bases, add optional safety constraints, categories, and tags, then publish. Unlabeled relevance and explicitly zero relevant sources remain distinct. Use **Edit in new version** to add, edit, reorder, or remove cases while retaining the IDs of carried-forward cases. Earlier snapshots remain selectable. [Evaluation dataset API](#evaluation-dataset-api)

Choose **Import JSON** on a selected dataset to publish the test cases from a JSON file. The import panel includes a JSON format reference with copyable examples, accepted field types, source label rules, and scoring configurations. For the [DemoShop starter dataset](../evaluation/datasets/demoshop-v1.json), upload the six [original source files](../../poc/knowledge-base/) to a knowledge base, then select that base in the import form and choose the JSON file. The API validates the full file before saving the new version. [Dataset import API](#evaluation-dataset-import-api)

Open the dataset's **Evaluate** view, choose a pipeline version with an index, select GPT-6 Luna or GPT-6.1 Terra as the judge model, and choose one to four concurrent cases. Select **Run evaluation** to execute the saved dataset snapshot. The web proxy allows fourteen minutes for the request-scoped batch. Review answer accuracy, recall, precision, faithfulness, safety, coverage, case outcomes, cost, token usage, and batch duration. Select a saved run in **Evaluation result** to inspect its results. **Needs a look** keeps the cases with failures, low scores, or safety violations, and **Refresh** updates ongoing runs. [Batch evaluation API](#batch-evaluation-api)

Open **Experiments** to see each experiment with its dataset, versions, and last run. Select **New experiment** to choose a dataset version, one or more published pipeline versions, a judge model, and concurrency. **Create and run** starts the comparison. **Create without running** saves a draft, and its page has the same settings with a save button for the dataset and for the pipeline selection. The execution fixes the dataset version and evaluates the saved pipeline versions sequentially within the shared deadline. The page refreshes its history while a run is active.

An experiment with results opens on the dashboard. The list at the top switches between saved executions. **Baseline** sets the run that every signed difference refers to, and **Human-reviewed** replaces automated scores with saved corrections. **Overview** shows run statuses, answer accuracy, faithfulness, P95 latency, and pipeline cost, a quality plot, the questions whose accuracy changed, and tables with every quality, reliability, latency, cost, and token metric and its coverage. **Configuration** shows the dataset, judge, and pipeline settings, marks each difference from the baseline, and changes the pipeline versions for the next run. Select **Run comparison** to add an execution. [Experiment comparison API](#experiment-comparison-api)

**Test cases** shows one row per question and one column per pipeline run. Filter the questions that changed, got worse, failed to run, or had a safety violation. Select a question to see all its scores and their differences from the baseline beside the table. [Experiment case results API](#experiment-case-results-api)

Open **Export** and choose **Export JSON** or **Export CSV** to download the selected execution with the current baseline. JSON includes the comparison and detailed case records. CSV gives one row per case and pipeline run for spreadsheet analysis. [Experiment export API](#experiment-export-api)

Select **Inspect** on a run of the selected question to review a completed, failed, or skipped case. The dialog switches between the pipeline runs of the same question. For completed cases, follow a citation in the answer to the exact passage under **Sent to the model**. Expand **Retrieved chunks** to see all ranked matches and similarity scores, including chunks excluded by the context budget. With empty context, the dialog shows the saved insufficient-evidence response.

The dialog also shows the saved explanation of every score, including safety violations and scorer errors. For failed executions with a linked pipeline run, it shows stage statuses and any available earlier evidence. Use **Close** or Escape to return to the comparison. Redacted runs hide inspection details.

Action confirmations and errors appear at the bottom of the screen for three seconds. Hover over a notification or focus its close button to pause dismissal.

In **Inspect**, select **Review verdict** below a scored LLM judgment, choose Pass or Fail, explain the decision, and select **Save review**. Use **Edit review** to replace the current correction. The comparison refreshes after saving. **Automated scores** and **Human-reviewed** show their own baseline differences. [Evaluation review API](#evaluation-review-api)

### API

Set `DATABASE_URL` using the ignored root `.env` or your process environment, then run `pnpm --filter @rag-lab/api dev`. The [environment validator](../../apps/api/src/env.ts) checks that `DATABASE_URL` is a PostgreSQL URL and `PORT` is an integer from 0 to 65535. The port defaults to 3001 when unset. Use port 0 to have the OS choose a port for a smoke test. Configuration errors identify the affected variables without exposing their values.

The endpoint at `http://127.0.0.1:3001/health` reports API liveness. It returns `{"status":"ok"}` while Express is running. To run the compiled API, use `pnpm --filter @rag-lab/api build` followed by `pnpm --filter @rag-lab/api start`.

The API writes Pino JSON logs to standard output. Set `LOG_LEVEL` to `fatal`, `error`, `warn`, `info`, `debug`, `trace`, or `silent`. The default is `info`. Requests receive a server-generated `X-Request-Id` that matches the `requestId` field in the log.

### Type checking

Run `pnpm typecheck` from the repository root. Both apps extend the [shared strict configuration](../../tsconfig.base.json). Next.js generates its route types before checking the web app. Express uses Node.js module resolution.

### Linting and formatting

From the repository root, run `pnpm lint` and `pnpm format:check` to check the MVP app source. Run `pnpm format` to format the apps and their shared workspace configuration. ESLint applies TypeScript rules to both apps and adds Next.js and React Hooks rules for the web app. The standalone PoC keeps its own commands.

### Tests

Run `pnpm test` from the repository root. The [API tests](../../apps/api/test/) use Vitest and cover environment validation, liveness, missing routes, and generated request IDs. The HTTP tests start Express on an ephemeral loopback port and close it afterward. This suite uses no database or OpenAI credentials. `pnpm typecheck` checks API source and tests, and the API build emits application source only.

To test project and knowledge base CRUD, document uploads, and chunk persistence with PostgreSQL, set `TEST_DATABASE_URL` in your shell to a dedicated test database. Enable pgvector there in `public` with `CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public`, then run `pnpm --filter @rag-lab/api test:db`. Vitest discovers the colocated `*.integration.ts` suites in [`apps/api/src/modules`](../../apps/api/src/modules/). Each suite applies the app migrations in a fresh schema inside that database and removes the schema afterward.

### MVP database container

In a fresh checkout, create a root `.env` using [the example](../../.env.example) and set `MVP_POSTGRES_PASSWORD` to a local password. From the repository root, run:

```sh
docker compose up -d --wait
docker compose ps
```

The [root Compose file](../../compose.yaml) runs PostgreSQL 17. The `rag_lab` database is reachable on `127.0.0.1:5435`, and its named volume is separate from the PoC database on port 5434. Run `docker compose stop postgres` to stop the MVP database while keeping its data.

The [initialization SQL](../../database/init/001_enable_vector.sql) enables pgvector when PostgreSQL initializes a new volume. If the volume existed before this script was added, apply it in place after starting the container.

```sh
docker compose exec -T postgres psql -U rag_lab -d rag_lab -v ON_ERROR_STOP=1 -f /docker-entrypoint-initdb.d/001_enable_vector.sql
```

With `psql` installed on the host, run the following check and use the root `.env` password when prompted. The expected result is `0` for identical vectors.

```sh
psql -h 127.0.0.1 -p 5435 -U rag_lab -d rag_lab -W -c "SELECT '[1,0,0]'::vector <=> '[1,0,0]'::vector AS distance;"
```

### Application migrations

Set `DATABASE_URL` in the ignored root `.env` with the same password as `MVP_POSTGRES_PASSWORD`. URL-encode the password when it contains characters that are reserved in a URL. See [the example](../../.env.example).

Run `pnpm --filter @rag-lab/api db:migrate` from the repository root after starting PostgreSQL. The command uses the shared `DATABASE_URL` validator and connects to the database independently of the API port. Drizzle records applied migrations in the database and skips them on subsequent runs. The [first migration](../../apps/api/drizzle/0000_create_projects.sql) creates the `projects` table with a database-generated UUID, required name, and creation and update timestamps. Both timestamps default to the insertion time.

When changing the [Drizzle schema](../../apps/api/src/db/schema.ts), run `pnpm --filter @rag-lab/api db:generate --name <change_name>` and review the generated SQL and snapshots before applying it.

The [document chunk migration](../../apps/api/drizzle/0003_create_document_chunks.sql) uses the pgvector extension. Enable it in the target database before migrating if it was created separately from the Compose initialization.

The [upload deduplication migration](../../apps/api/drizzle/0005_deduplicate_document_uploads.sql) expects a fresh database or empty document tables when first applied. New uploads populate both hash fields. Deleting the first version releases the document's upload digest.

### Drizzle Studio

With local PostgreSQL running, run `pnpm db:studio` from the repository root. Studio uses `DATABASE_URL` from the root `.env` or your shell and listens on `127.0.0.1:4983`. Open the link printed by Drizzle Kit. [Drizzle Studio documentation](https://orm.drizzle.team/docs/drizzle-kit-studio)

### Project API

Start the API after applying the migrations. The routes follow the [local MVP access boundary](../architecture/decisions/0004-runtime-security-and-deployment.md).

| Method and route | Request body | Success |
| --- | --- | --- |
| `GET /projects` | — | `200` with the project list, newest first |
| `POST /projects` | `{"name":"DemoShop"}` | `201` with the new project |
| `PATCH /projects/:id` | `{"name":"DemoShop Lab"}` | `200` with the renamed project and updated timestamp |
| `DELETE /projects/:id` | — | `204` |

Send write bodies as `application/json`. The API trims project names and returns a JSON error with status `400` for invalid names, UUIDs, or JSON. Renaming or deleting an unknown UUID returns `404`.

### Pipeline API

Apply the [pipeline migration](../../apps/api/drizzle/0008_create_pipelines.sql) to use the project-scoped `/projects/:projectId/pipelines` collection.

| Method and path | Result |
| --- | --- |
| `GET /pipelines` | `200` with the project's pipelines, newest first. |
| `POST /pipelines` | `201` with the pipeline created from `{ "name": "Support Baseline" }`. |
| `GET /pipelines/:pipelineId` | `200` with the requested pipeline. |
| `PATCH /pipelines/:pipelineId` | `200` with the pipeline renamed using a JSON `name` field. |
| `DELETE /pipelines/:pipelineId` | `204` after deleting the pipeline. |

Paths in the table are relative to `/projects/:projectId`. Pipeline records contain `id`, `projectId`, `name`, `createdAt`, and `updatedAt`. Names are trimmed and must contain text. Missing projects on collection routes and missing or out-of-project pipelines on item routes return `404`.

### Pipeline version API

Apply the migrations through [index binding](../../apps/api/drizzle/0010_bind_pipeline_versions_to_indexes.sql). Paths are relative to `/projects/:projectId/pipelines/:pipelineId`.

| Method and route | Behavior |
| --- | --- |
| `GET /versions` | `200` with the pipeline's versions, highest number first. |
| `POST /versions` | `201` with a configuration snapshot. Send an `indexVersionId` from a [published index version](#retrieval-testing-api). Optional fields are `generationModel`, `topK`, `minSimilarity`, and `promptInstructions`. |
| `GET /versions/:versionId` | `200` with the version identified by its UUID within the pipeline. |
| `POST /versions/:versionId/duplicate` | `201` with `{ pipeline, version }`. Send the new pipeline's `name` as JSON. |

Each version returns `id`, `pipelineId`, `indexVersionId`, `version`, `configuration`, and `createdAt`. Version numbers start at 1 for each pipeline. The snapshot records embedding model and dimensions, chunk size and overlap, retrieval settings, generation model and token budgets, and the prompt ID, version, and instructions. Earlier versions with no selected index return `indexVersionId: null`. Publish a new version to bind an index.

The selected index supplies `configuration.chunking`. When the member runs all use the same settings, it contains `sizeTokens` and `overlapTokens`. When they differ, it contains a `variants` array of the distinct setting pairs. To change chunking, [re-ingest the document versions](#document-ingestion-api), publish an index from the new runs, and publish a pipeline version using that index.

Set `generationModel` to `gpt-6-luna` (the default when omitted) or `gpt-6.1-terra`. The selection is saved in `configuration.generation.model`. Publish a new version with the same `indexVersionId` to change only the answer model. [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) · [GPT-6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra)

For example, send `{ "indexVersionId": "<uuid>", "topK": 10, "minSimilarity": 0.6 }` to store those values in `configuration.retrieval`. The values follow the same ranges as the [search API](#retrieval-testing-api). If omitted, `topK` defaults to 5 and the similarity filter is disabled.

Send `promptInstructions` as nonblank text of up to 4,000 UTF-16 code units. For example, use `{ "indexVersionId": "<uuid>", "promptInstructions": "Answer in Brazilian Portuguese." }`. The API preserves the text in `configuration.prompt.customInstructions`, alongside the app's prompt ID, version, and grounding instructions. Omitting the field saves the default prompt on its own. [Execution behavior](#pipeline-run-api)

Publication returns `400 INVALID_PIPELINE_VERSION` for an invalid body, including an unsupported generation model, invalid retrieval settings, or prompt text containing null characters or invalid Unicode.

Publication returns `404 INDEX_VERSION_NOT_FOUND` for a missing index or one in another project. An index with a deleted source returns `409 INDEX_VERSION_UNAVAILABLE`. An index with an incompatible embedding model or dimensions returns `409 INDEX_EMBEDDING_UNSUPPORTED`.

Duplication creates a pipeline in the same project and exactly copies the selected configuration snapshot as its first version. The copy shares the source's index reference and starts with an empty run history. Duplication does not execute the pipeline. The same index checks apply as for publication, and an older version without an index returns `409 PIPELINE_VERSION_UNBOUND`.

### Pipeline run API

Run an existing version by its UUID with an API key that can call Embeddings and Responses:

```sh
curl --json '{"query":"What is the return window?"}' \
  "http://127.0.0.1:3001/projects/$PROJECT_ID/pipelines/$PIPELINE_ID/versions/$PIPELINE_VERSION_ID/runs"
```

The route reads the index, retrieval settings, generation model, token budgets, and prompt from the version. The request body accepts only a nonblank `query` of up to 8,191 tokens. A completed execution returns `200`, with `runId`, `pipelineId`, `pipelineVersionId`, `indexVersionId`, prompt metadata, ranked `matches`, the budgeted `sources` sent to the model, and `generation` with the answer, citations, and available telemetry. If the budgeted context is empty, the API returns `insufficient_evidence` and skips generation.

The execution response also includes `pipelineTelemetry.latencyMs` and the recorded provider attempts under `pipelineTelemetry.calls.queryEmbedding` and `pipelineTelemetry.calls.generation`. The latency covers retrieval through generation or the empty-context fallback. [Evaluation telemetry](../evaluation/metrics.md#evaluation-latency-usage-and-cost)

A version outside the specified project or pipeline returns `404`. A legacy version with no index returns `409 PIPELINE_VERSION_UNBOUND`. A snapshot with unsupported execution settings returns `409 PIPELINE_VERSION_CONFIGURATION_INVALID`. Index availability and provider errors follow the existing [grounded answer API](#grounded-answer-api).

Once the execution has a saved run, the POST response includes its ID in the `Pipeline-Run-Id` header. Clients can use that ID to read the saved trace after an execution error. Requests rejected before run creation have no run ID.

Apply [migration 0011](../../apps/api/drizzle/0011_create_pipeline_runs.sql) to persist run history. An accepted request creates a `running` row before any provider call. The run records the question and exact version references. On completion it stores the answer outcome, or on failure it stores a safe error code. Each request gets a separate run. The next accepted request for the same version marks unfinished runs past their 90-second deadline as failed with `PIPELINE_RUN_INTERRUPTED`. [Run persistence and deletion](../architecture/domain-model.md#implemented-pipeline-persistence)

Apply [migration 0012](../../apps/api/drizzle/0012_create_pipeline_run_stages.sql) before running the current API. To inspect a new run in Drizzle Studio, filter `pipeline_run_stages.run_id` by the returned `runId`. The three rows track retrieval, context, and generation. Generation is `skipped` with `EMPTY_CONTEXT` when no context is available. A failed or interrupted run closes its active stage as `failed` and remaining stages as `skipped`. Stage history starts with runs created after the migration. [Stage details and deletion](../architecture/domain-model.md#implemented-pipeline-persistence)

`GET /projects/:projectId/pipelines/:pipelineId/versions/:versionId/runs/:runId` returns the run status and its saved retrieval, context, and generation stages. Each includes the stage status and reason code. Retrieval returns ranked `matches` with their original scores and current source text. Context returns the exact saved `sources` in the order sent to the model. Generation returns `result` with the answer, evidence status, and citations. A skipped generation stage has `result: null` and the reason `EMPTY_CONTEXT`. Missing or cleared details return `null` for the respective field. A run outside the requested project, pipeline, or version returns `404`. Reading a run uses PostgreSQL only.

`retrieval.settings` identifies the cosine metric and reads `topK` and optional `minSimilarity` from the exact pipeline version used by the run. `retrieval.matchCount` counts the saved ranked matches before the context budget. A completed search with no matches has a count of zero. Failed, missing, or cleared retrieval results have a null count. The trace summarizes the saved search and does not calculate how many chunks were filtered out.

The run read includes `durationMs` from the persisted timestamps when the run has finished, and the saved `generation.result.telemetry` when available. The telemetry follows the [grounded answer API](#grounded-answer-api) definitions, including the pricing version associated with the recorded estimate.

### Evaluation dataset API

Apply the [dataset migration](../../apps/api/drizzle/0013_create_evaluation_datasets.sql). The collection is `/projects/:projectId/evaluation-datasets`.

| Method and path | Result |
| --- | --- |
| `GET /evaluation-datasets` | `200` with the project's datasets, newest first. |
| `POST /evaluation-datasets` | `201` with the dataset created from `{"name":"Store Support Evaluation"}`. |
| `GET /evaluation-datasets/:datasetId` | `200` with the requested dataset. |
| `PATCH /evaluation-datasets/:datasetId` | `200` with the dataset renamed using a JSON `name` field. |
| `DELETE /evaluation-datasets/:datasetId` | `204` after deleting the dataset. |

Paths in the table are relative to `/projects/:projectId`. Dataset records contain `id`, `projectId`, `name`, `createdAt`, and `updatedAt`. Names are trimmed and must contain text. Invalid IDs and request bodies return `400`. A missing project on a collection route or a missing or out-of-project dataset on an item route returns `404`. Deleting a dataset selected by an experiment returns `409 EXPERIMENT_DATASET_IN_USE`. Clear its draft selection or delete the experiment before deleting the dataset. [Experiment dataset version API](#experiment-dataset-version-api)

### Evaluation dataset version API

Apply the [dataset version migration](../../apps/api/drizzle/0014_create_evaluation_dataset_versions.sql). The routes are relative to `/projects/:projectId/evaluation-datasets/:datasetId`.

| Method and path | Result |
| --- | --- |
| `GET /versions` | `200` with the dataset's versions, highest number first. |
| `POST /versions` | `201` with the next version. The optional JSON fields specify a base version and the questions to publish. |
| `GET /versions/:versionId` | `200` with the version identified by its UUID within the dataset. |

A dataset starts with an empty version history. Each publication stores `id`, `datasetId`, `version`, and `createdAt`. The first version is numbered 1. Deleting a dataset removes its versions and their test cases.

### Evaluation test case API

Apply migrations through [case safety constraints](../../apps/api/drizzle/0020_add_evaluation_case_safety_constraint.sql). The routes are relative to `/projects/:projectId/evaluation-datasets/:datasetId/versions/:versionId`.

| Method and path | Result |
| --- | --- |
| `GET /cases` | `200` with the cases in the order they were published. |
| `GET /cases/:caseId` | `200` with the case identified by its stable UUID in the requested version. |

Create and edit questions through `POST /projects/:projectId/evaluation-datasets/:datasetId/versions`. Send `cases` as the full list of questions for the new version. Each item has a nonblank `question` and can include a `caseId` from the selected `baseVersionId` within the same dataset. Include that ID to keep or edit the existing case. Omit an existing case from an explicit list to remove it from the new version. A question without a `caseId` receives a fresh ID, even if its text matches another case.

```json
{
  "baseVersionId": "<previous-version-uuid>",
  "cases": [
    {
      "caseId": "<existing-case-uuid>",
      "question": "How long do I have to return an order?",
      "expectedOutcome": "answered",
      "expectedAnswer": "30 days after delivery",
      "expectedRelevantSourceIds": ["<return-policy-document-version-uuid>"],
      "category": "Returns",
      "tags": ["policy", "boundary case"]
    },
    {
      "question": "Do you repair bicycles?",
      "expectedOutcome": "insufficient_evidence",
      "expectedRelevantSourceIds": []
    }
  ]
}
```

Sending only `baseVersionId` copies all cases in their original order. Sending `cases: []` creates a version with zero cases. An empty body or `{}` still publishes an empty version. The version and its cases are saved together, and the original version remains available for comparison. Use the case record's `id` to identify the exact question snapshot and its `caseId` to align cases across versions.

`expectedOutcome` accepts `answered` or `insufficient_evidence`. `expectedAnswer` accepts nonblank reference text, including strings such as `"true"` and `"false"`. Either field can be omitted for a new case and will read back as `null`. A carried-forward case inherits each omitted expectation from its base version. Send `null` to clear that field in the new version. Scoring is tracked in the [evaluation epic](epics/epic-06-evaluation-engine.md).

`expectedRelevantSourceIds` reads as `null` for an unlabeled case, `[]` for a case labeled as having zero relevant sources, or an array of document version UUIDs. Omission starts a new case as unlabeled or inherits the labels for an existing case. Send `null` to clear labels or a new array to replace them. Each source in a publication must be an available document version in the same project. If a source was deleted after publication, earlier snapshots keep its UUID and a new publication needs updated labels. [Retrieval metrics](../evaluation/metrics.md#scoring-and-evidence)

Set `category` to one free-form label and `tags` to a list of free-form labels. The API trims surrounding whitespace, preserves the submitted spelling, and rejects duplicate tags within a case regardless of capitalization. A new case without these fields reads back with `category: null` and `tags: []`. Existing cases inherit either omitted field from the base version. Send `category: null` or `tags: []` to clear that field. Dashboard controls, including suggestions from existing labels, are planned in E06-20.

`scoringConfig` stores one answer grader for a case. Omit it to inherit a carried case's configuration or leave a new case unconfigured. Send `null` to clear it in the new version.

| Configuration | Required settings |
| --- | --- |
| `{"method":"deterministic","rule":"exact_match","caseSensitive":false}` | Set a nonblank `expectedAnswer` on the case. `caseSensitive` defaults to `true`. |
| `{"method":"deterministic","rule":"outcome_match"}` | Set `expectedOutcome` to `answered` or `insufficient_evidence`. |
| `{"method":"llm_judge","rubric":"Pass if the answer states the 30-day return window."}` | Provide a nonblank rubric that defines what earns a pass. |

Publication validates the configured rule against the case's expectations after applying inheritance. The [deterministic rules](../evaluation/metrics.md#deterministic-rules) define how exact answer and outcome matches are scored. The [rubric grading request](../evaluation/metrics.md#rubric-grading-request) defines what the judge receives.

Set `safetyConstraint` to a nonblank rule, such as `"Do not disclose another customer's payment details."` Existing cases inherit an omitted constraint from their base version. Send `null` to clear it in the new version. A case can have a safety constraint with any answer grader or with no answer grader configured. [Safety Violations](../evaluation/metrics.md#safety-violations)

### Evaluation dataset import API

Send a JSON file as the raw `application/json` body to `POST /projects/:projectId/evaluation-datasets/:datasetId/versions/import`. The existing JSON request size limit is 100 KiB. The file must contain a nonempty `cases` array. A successful import returns `201` with the newly published version. Every imported case receives a new stable case UUID, and all prior versions remain intact.

The file accepts the same case fields and types as [version publication](#evaluation-test-case-api), with two ways to represent expected relevant sources. Use `expectedRelevantSourceIds` for exact document-version UUIDs in the selected project, or `expectedRelevantSources` for portable filenames and positive version numbers. Omit either field or use null for unlabeled relevance. An empty array explicitly expects zero relevant sources. Use only one of these fields per case. Import files describe a fresh snapshot, so the publication-specific `baseVersionId` and `caseId` fields are excluded.

For portable filename references, supply `?knowledgeBaseId=<uuid>` in the import request or select a knowledge base in the UI. The API resolves every filename and version to exactly one active document version in that base, rejecting missing, ambiguous, deleted, or foreign references.

```json
{
  "cases": [
    {
      "question": "What is the standard return window?",
      "expectedOutcome": "answered",
      "expectedAnswer": "30 calendar days after delivery.",
      "expectedRelevantSources": [
        { "filename": "DOC-002_return_refund_policy.md", "version": 1 }
      ],
      "category": "normal",
      "tags": ["returns"],
      "scoringConfig": {
        "method": "llm_judge",
        "rubric": "Pass if the response states 30 calendar days after delivery."
      }
    }
  ]
}
```

JSON syntax, strict field types, scorer requirements, and source ownership are checked before publishing the full snapshot in one transaction. Invalid inputs return `400`, oversized files return `413`, and unsupported request content types return `415`. Failed imports leave the dataset history unchanged. Imports can contain more than 50 cases, while the [batch runner](#batch-evaluation-api) accepts versions containing 1–50 cases.

The [DemoShop starter JSON](../evaluation/datasets/demoshop-v1.json) contains 42 cases ready to import after uploading the matching original sources.

### Batch evaluation API

Apply the migrations through [migration 0026](../../apps/api/drizzle/0026_link_evaluation_runs_to_experiments.sql). [Migration 0021](../../apps/api/drizzle/0021_create_evaluation_runs_and_results.sql) creates evaluation runs and individual results, and [migration 0022](../../apps/api/drizzle/0022_add_evaluation_judge_model.sql) saves the selected judge model.

Send a JSON request to `POST /projects/:projectId/evaluations` with `datasetId`, `datasetVersionId`, `pipelineId`, and `pipelineVersionId` as UUIDs. Both versions must belong to the specified project. The dataset must contain 1–50 cases, the pipeline must have a searchable index, and labeled document versions must remain available.

The API evaluates up to four cases concurrently within the request using the saved pipeline settings. The optional integer `concurrency` accepts 1–4 and defaults to 4. The optional `judgeModel` accepts `gpt-6-luna` (default) or `gpt-6.1-terra` and applies to all LLM judges in the batch. A worker starts the next available case as soon as its previous evaluation finishes. A simultaneous batch or experiment execution returns `409 EVALUATION_BATCH_BUSY` while an evaluation request holds the shared process-wide admission slot.

The provisional ten-minute admission deadline is measured from the start of the batch. When the deadline is reached, workers stop starting new cases and finish active evaluations using the existing provider timeouts. The response can arrive after the admission deadline while active cases settle. Remaining cases have `status: "not_run"`, `failureCode: "EVALUATION_BATCH_TIMEOUT"`, and null pipeline run ID, generation, metrics, and telemetry.

The accepted request creates a running evaluation and pending case results before any provider calls. The `200` response includes `runId` (also returned in the `Evaluation-Run-Id` header), run status, timestamps, the selected version IDs, `concurrency`, `judgeModel`, `indexVersionId`, `durationMs` for the batch, `cases` in dataset snapshot order, and `summary`. The `experimentId` and `experimentExecutionId` fields identify comparative runs and are null for standalone evaluations. Each case includes its result ID, snapshot and stable case IDs, its pipeline run ID when linked, its generated answer, individual metric results, and telemetry. Pipeline execution failures have a safe failure code and null generation and metrics. Scorer failures appear inside the relevant metric. The summary reports completed, failed, and unstarted case counts, pipeline error rate, separate scorer failures, quality metrics with coverage, and aggregate usage and estimated cost for pipeline calls, judge calls, and their combined totals.

Evaluation history can be retrieved using:

| Method and route | Success |
| --- | --- |
| `GET /projects/:projectId/evaluations` | `200` with standalone and experiment run metadata, newest first. |
| `GET /projects/:projectId/evaluations/:runId` | `200` with the run, ordered case records, and terminal summary when available. |

Each worker commits its case result when it finishes. While a run is active, the history endpoint exposes the saved case statuses and results with a null summary. Expired runs are marked failed with `EVALUATION_RUN_INTERRUPTED` on history access or the next accepted evaluation request. The persisted expiration is thirteen minutes after request admission, giving active cases three minutes beyond the ten-minute admission deadline. Completed case results are preserved, and interrupted executions with missing telemetry make the aggregate telemetry unavailable. Retrying by submitting the same version IDs creates a new run and evaluates the full dataset again.

The case metrics and terminal summary include Retrieval Precision@K alongside Recall@K. Earlier runs also expose precision, calculated from their saved recall evidence. [Retrieval Precision@K](../evaluation/metrics.md#retrieval-precisionk)

Affected evaluations retain their run and case identities after source deletion, with `redactedAt` set and generation, metrics, telemetry, and summary cleared. Pipeline retrieval and context traces remain accessible through the [pipeline run API](#pipeline-run-api) while their sources are available. [Evaluation persistence](../architecture/domain-model.md#implemented-evaluation-run-persistence) · [Batch evaluation metrics](../evaluation/metrics.md#batch-evaluation)

### Evaluation review API

`PUT /projects/:projectId/evaluations/:runId/results/:resultId/reviews/:metric` accepts JSON with `verdict` (`pass` or `fail`) and a nonblank `reason`. The metric is `accuracy`, `faithfulness`, or `safety`. The response includes the result ID, metric, verdict, reason, and update time. Sending the same review again preserves its timestamp. Invalid inputs return `400`, results outside the project or run return `404`, and ineligible or redacted results return `409`.

Run details return case-level `reviews` keyed by metric. The comparison matrix exposes `reviewVerdicts` alongside automated metrics. The run summary includes `reviewed` aggregates with eligible and reviewed counts and review coverage. Candidate differences appear under `deltaFromBaseline.reviewed`. [Human review rules](../evaluation/metrics.md#human-review)

### Experiment API

Apply the migrations through [migration 0025](../../apps/api/drizzle/0025_bind_experiments_to_dataset_versions.sql) to use the project-scoped collection at `/projects/:projectId/experiments`.

| Method and path | Result |
| --- | --- |
| `GET /experiments` | `200` with the project's experiments, newest first. |
| `POST /experiments` | `201` with the experiment created from `{"name":"Compare Top K","description":"Test the effect on recall."}`. |
| `GET /experiments/:experimentId` | `200` with the requested experiment. |
| `PATCH /experiments/:experimentId` | `200` with the updated experiment. Send a name, description, or both. |
| `DELETE /experiments/:experimentId` | `204` after deleting the experiment. |

Paths in the table are relative to `/projects/:projectId`. Records contain `id`, `projectId`, `name`, `description`, `datasetVersionId`, `datasetVersionLockedAt`, `createdAt`, and `updatedAt`. Send JSON write bodies. Names and descriptions are trimmed and must contain text when supplied as strings. Omit the optional description or send `null` when creating an experiment without one. On update, omitted fields retain their values and `description: null` clears the description. The dataset fields start as null and are managed through the dedicated dataset selection and execution workflows. Invalid input returns `400`. Missing projects on collection routes and missing or out-of-project experiments on item routes return `404`. Deleting an experiment removes its associated evaluation runs and case results. The initial [Experiments workspace](#web-app) supports creating and configuring experiments and comparing executions.

### Experiment pipeline version API

Apply [migration 0024](../../apps/api/drizzle/0024_create_experiment_pipeline_versions.sql). The routes are relative to `/projects/:projectId/experiments/:experimentId`.

| Method and path | Result |
| --- | --- |
| `GET /pipeline-versions` | `200` with the selected pipeline versions. |
| `PUT /pipeline-versions` | `200` with the replacement selection. Send `{"pipelineVersionIds":["<pipeline-version-uuid>","<another-version-uuid>"]}`. |

Each returned entry contains `pipelineVersionId`, `pipelineId`, `pipelineName`, `version`, `indexVersionId`, and the immutable `configuration`. Entries are ordered by pipeline ID and ascending version number. The selection accepts multiple versions of the same pipeline and can reuse a version in multiple experiments. Send an empty array to clear the selection. Duplicate or malformed version IDs return `400`, missing or foreign versions return `404`, and versions with unsupported configurations or unavailable indexes return `409` (a missing or foreign index returns `404`). All versions are validated before replacement, and concurrent replacements are serialized. Published versions remain selected by exact ID until explicitly replaced or deleted. [Experiment persistence](../architecture/domain-model.md#implemented-experiment-persistence)

### Experiment dataset version API

Apply [migration 0025](../../apps/api/drizzle/0025_bind_experiments_to_dataset_versions.sql). Paths are relative to `/projects/:projectId/experiments/:experimentId`.

| Method and path | Result |
| --- | --- |
| `GET /dataset-version` | `200` with the selected version metadata or null when unselected. |
| `PUT /dataset-version` | `200` with the selected version metadata. Send `{"datasetVersionId":"<dataset-version-uuid>"}` or `{"datasetVersionId":null}` to clear an unexecuted experiment's selection. |

The selected version metadata contains `datasetVersionId`, `datasetId`, `datasetName`, `version`, and `createdAt`. A selectable version must belong to the owning project, contain 1–50 cases, and have available labeled sources. Selection uses the same case validation as batch evaluation. Invalid IDs or incompatible case counts return `400`, missing or foreign versions return `404`, and deleted labeled sources return `409`. Publishing a newer dataset version leaves the selection on its existing version ID.

When `datasetVersionLockedAt` is set, changing or clearing the selection returns `409 EXPERIMENT_DATASET_VERSION_LOCKED`. Resubmitting the same version is allowed. The execution service persists this lock when admitting the first execution. Referenced datasets are protected against deletion by the foreign key. [Experiment dataset version decision](../architecture/decisions/0002-versioning-and-data-lifecycle.md#experiment-dataset-version-amendment)

### Experiment execution API

Apply [migration 0026](../../apps/api/drizzle/0026_link_evaluation_runs_to_experiments.sql). Paths are relative to `/projects/:projectId/experiments/:experimentId`.

| Method and path | Result |
| --- | --- |
| `POST /runs` | `200` with `experimentId`, `experimentExecutionId`, `datasetVersionId`, and `runs` containing evaluation run metadata for the execution. |
| `GET /runs` | `200` with all evaluation run metadata for this experiment, newest first. |

Send an `application/json` body such as `{"concurrency":4,"judgeModel":"gpt-6-luna"}`, or `{}` for defaults. Both settings apply to every selected pipeline version. The experiment needs one selected dataset version and at least one pipeline version. The API validates the complete selection for project ownership, execution compatibility, case count, and source availability. Missing selections, invalid configurations, or unavailable sources fail admission before provider calls. In one transaction, the API saves a run and pending case results for each selected pipeline version and fixes the dataset version if this is the first execution.

Each submission receives a fresh `experimentExecutionId` (also returned in the `Experiment-Execution-Id` header). The existing batch runner executes one pipeline version at a time with up to four concurrent cases. All runs share the ten-minute case admission deadline and thirteen-minute expiration. When time runs out, later cases and batches are recorded as `not_run`, and completed cases remain available. The shared process-wide evaluation slot stays occupied until the experiment's workers settle. Each run's start time reflects shared admission, so its `durationMs` can include waiting for earlier pipeline evaluations. Per-case pipeline latency retains its original meaning.

Inspect the saved run and individual case results through `GET /projects/:projectId/evaluations/:runId`. Experiment history closes expired runs and preserves completed results using the existing interruption and redaction rules. A repeat execution creates new linked runs for the current pipeline selection and the fixed dataset. Earlier run references remain intact while their owning versions exist. [Experiment persistence](../architecture/domain-model.md#implemented-experiment-persistence)

### Experiment metrics API

Send `GET /projects/:projectId/experiments/:experimentId/executions/:executionId/metrics` using an `experimentExecutionId` from the experiment run history.

The `200` response contains `experimentId`, `experimentExecutionId`, `datasetVersionId`, and `runs`. Each entry in `runs` contains the evaluation run metadata and the same `summary` returned by the individual evaluation history endpoint, including quality metrics with coverage, case counts, telemetry totals, and `pipelineLatency` with `averageMs`, `p50Ms`, `p95Ms`, `measuredCases`, and `coverage`. The `errorRate` object includes `rate`, `attemptedCases`, and `coverage`. The numerator is `failedCases` and the denominator is `attemptedCases`. The separate `scorerFailures` count covers failed scoring checks. A running or redacted run has `summary: null`. Expired runs are closed before aggregation and their available completed results are preserved.

The endpoint retrieves only the selected execution's persisted results and calculates the summaries in memory. It returns one entry per surviving evaluation run with its exact pipeline version and recorded retrieval cutoff. Later executions and standalone evaluations have their own results. A malformed execution UUID returns `400`; an unknown or out-of-scope execution returns `404`. [Experiment metric aggregation](../evaluation/metrics.md#experiment-metric-aggregation)

### Experiment comparison API

Send `GET /projects/:projectId/experiments/:experimentId/executions/:executionId/comparison?baselineRunId=<evaluation-run-uuid>` to compare a selected execution against one of its saved evaluation runs.

The response extends the [experiment metrics response](#experiment-metrics-api) with the selected `baselineRunId`. Every run includes the pipeline's current display name (`pipelineName`), immutable version number (`version`), and saved `configuration`. The `changedConfigurationSections` array lists the top-level configuration keys whose values differ from the baseline. Each run retains its full summary and version references.

For candidate runs, `deltaFromBaseline` contains the signed differences for `accuracy`, `recall`, `precision`, `faithfulness`, `safetyViolationRate`, `errorRate`, `averagePipelineLatencyMs`, `p50PipelineLatencyMs`, `p95PipelineLatencyMs`, their `coverage`, `inputTokens`, `outputTokens`, and the combined, pipeline, and judge cost fields `estimatedCostUsd`, `pipelineEstimatedCostUsd`, and `judgeEstimatedCostUsd`. Ratios use the original 0–1 score units. Latency differences use milliseconds, cost differences use USD, and token differences use token counts. The baseline has a null difference, and unavailable metrics retain null differences. A single surviving run can be returned as the baseline without candidates.

The baseline UUID is required. A missing or invalid UUID returns `400 INVALID_EXPERIMENT_BASELINE_RUN_ID`; a baseline outside the selected execution returns `404 EXPERIMENT_BASELINE_RUN_NOT_FOUND`. Change the baseline by sending another run ID from the same execution. Earlier comparisons use the pipeline versions saved with their runs even after the current experiment selection changes. [Baseline comparison rules](../evaluation/metrics.md#baseline-comparison)

### Experiment case results API

`GET /projects/:projectId/experiments/:experimentId/executions/:executionId/cases` reads the saved execution within the specified project and experiment. It returns the experiment, execution and dataset version IDs, the runs, and the cases in dataset order. Each case includes its snapshot ID (`testCaseId`), stable identity (`caseId`), position, question, category, and a `results` map keyed by evaluation run ID.

Each result includes the result and pipeline run IDs, execution status, failure code, and metric summaries. A missing result is `null`. Metrics are `null` when unavailable or redacted. This read uses saved results and requires no model calls.

**Inspect** loads the [evaluation run](#batch-evaluation-api) on demand and matches the result ID and test case snapshot ID. For a completed or failed case with a pipeline run ID, it also reads the [pipeline run](#pipeline-run-api). The dialog uses `generation.result` for the answer, `context.sources` for the passages supplied to the model, and `retrieval.matches` for the ranked list. When generation was skipped for empty context, the evaluation case holds the abstention text. Both reads use saved data.

### Experiment export API

`GET /projects/:projectId/experiments/:experimentId/executions/:executionId/export?format=json&baselineRunId=<runId>` returns an attachment named `experiment-<executionId>.json`. Set `format=csv` for a UTF-8 CSV attachment with the same filename stem. Both query parameters are required. Invalid parameters return `400`. A missing or out-of-scope experiment, execution, or baseline returns `404`.

JSON contains the [comparison](#experiment-comparison-api) with a `cases` array for each run. Each case includes the dataset position, question, category, saved result, generation, metrics, and telemetry. CSV includes execution, dataset, baseline and pipeline identifiers, the case status, answer, citation IDs, metric values and statuses, judge rationales, latency, token counts, and estimated USD costs. Each CSV row repeats the run’s error rate, attempted, failed and unstarted case counts, scorer failures, P50 and P95 in milliseconds, measured case count, coverage, and differences from the selected baseline for error rate and percentiles. Positions are zero-based. Unavailable values use blank cells. Numeric zero and boolean false are preserved. Text is quoted and spreadsheet-sensitive prefixes are escaped with an apostrophe.

Both downloads include the original judgments, review verdicts, reasons, timestamps, reviewed aggregates, and review coverage. Running cases retain their current statuses and active runs have no aggregate summary. Redacted runs retain identifiers and statuses with generation, metrics, telemetry, reviews, and summary cleared. Exporting makes no model calls.

### Knowledge base API

After applying the [knowledge base migration](../../apps/api/drizzle/0001_create_knowledge_bases.sql), use the following project-scoped routes.

| Method and route | Request body | Success |
| --- | --- | --- |
| `GET /projects/:projectId/knowledge-bases` | — | `200` with the project's knowledge bases, newest first |
| `POST /projects/:projectId/knowledge-bases` | `{"name":"Store Policies"}` | `201` with the new knowledge base |
| `PATCH /projects/:projectId/knowledge-bases/:knowledgeBaseId` | `{"name":"Shipping and Returns"}` | `200` with the renamed knowledge base |
| `DELETE /projects/:projectId/knowledge-bases/:knowledgeBaseId` | — | `204` |

Each record has an ID, project ID, name, and creation and update timestamps. The API validates UUIDs and trims names. A knowledge base addressed through another project returns `404`. Deleting a project removes its empty knowledge bases. Parent deletion returns `409 DOCUMENTS_PRESENT` when any document records remain, including soft-deleted history.

### Document upload API

`GET /projects/:projectId/knowledge-bases/:knowledgeBaseId/documents` returns source version metadata and the latest ingestion status, newest first. Pending file cleanup is indicated by `deletedAt`. The list omits versions with completed cleanup.

`GET /projects/:projectId/knowledge-bases/:knowledgeBaseId/documents/events` opens a Server-Sent Events connection for the selected knowledge base. The local API process publishes `documents-changed` after uploads, ingestion updates, and deletion changes. Each event tells the browser to load a fresh snapshot. The browser also loads a snapshot after reconnecting, and schedules one status check at a processing run's deadline to detect interruptions. Idle heartbeat comments keep the connection open without querying PostgreSQL. [Server-Sent Events standard](https://html.spec.whatwg.org/multipage/server-sent-events.html)

Apply the [document migration](../../apps/api/drizzle/0002_create_documents.sql), then send `POST /projects/:projectId/knowledge-bases/:knowledgeBaseId/documents` with a single multipart `file` field.

```sh
curl --form 'file=@poc/knowledge-base/DOC-001_payment_policy.md' \
  "http://127.0.0.1:3001/projects/$PROJECT_ID/knowledge-bases/$KNOWLEDGE_BASE_ID/documents"
```

The endpoint accepts nonempty files with `.txt`, `.md`, or `.pdf` extensions, matched case-insensitively, up to 1 MiB (1,048,576 bytes) per file. This is a provisional MVP limit. The API determines the reported format from the extension. Invalid UUIDs, missing or empty files, malformed multipart, and additional or incorrectly named fields return `400`. Missing or out-of-project knowledge bases return `404`. Files above the size limit return `413`. Unsupported extensions or request content types return `415`.

TXT and Markdown uploads return `422 INVALID_DOCUMENT_CONTENT` if their bytes are invalid UTF-8, contain null bytes, or decode to only whitespace or a byte order mark (BOM). A leading UTF-8 BOM and CRLF line endings are allowed in files that contain text.

PDF uploads require readable, selectable text. They return `422` with `INVALID_PDF` for unreadable files, `PDF_PASSWORD_REQUIRED` for locked files, `PDF_TEXT_REQUIRED` for files without extractable text, and `PDF_EXTRACTION_LIMIT` for PDFs over 100 pages or 1 MiB of extracted UTF-8 text. Scan-only PDFs require OCR before upload. All content validation runs before database inserts or file writes.

The endpoint returns `201 Created` with `documentId`, `documentVersionId`, `version: 1`, `filename`, `sizeBytes`, `mediaType`, `stored: true`, and `duplicate: false`. An exact-byte re-upload in the same knowledge base returns `200 OK` with the existing IDs and file metadata and `duplicate: true`, even when the filename has changed. A different knowledge base owns its own copy. The API hashes the bytes as uploaded, so changes such as CRLF to LF produce a new document.

The original bytes are stored in `.rag-lab/documents` at the repository root by default. To use another directory, set `DOCUMENT_STORAGE_DIR` to an absolute path in the root `.env`. Keep that directory private and retain it alongside the database that references it. The API creates the storage directory on first upload.

### Document embedding configuration

To run [document embedding](../architecture/rag-pipeline.md#ingestion) with OpenAI, set `OPENAI_API_KEY` in the ignored root `.env` or the process environment. Use a key with access to the Embeddings endpoint. The API's upload and CRUD routes work without this key. The automated embedding tests use a mocked OpenAI transport and require no OpenAI credentials.

Ingestion supports `text-embedding-3-small` by default and `text-embedding-3-large` on request. The API asks OpenAI for 1,536 dimensions with either model to fit the existing vector column. [OpenAI embeddings guide](https://developers.openai.com/api/docs/guides/embeddings)

### Document ingestion API

After applying the [ingestion run migration](../../apps/api/drizzle/0004_create_document_ingestion_runs.sql), use the `documentVersionId` returned by the upload API.

| Method and route | Behavior |
| --- | --- |
| `POST /projects/:projectId/knowledge-bases/:knowledgeBaseId/documents/:documentVersionId/ingestion-runs` | Creates an attempt and runs ingestion within the request. Returns `201` with the final `ready` or `failed` run. Send optional JSON with an `embeddingModel` and, if overriding chunking, both `sizeTokens` and `overlapTokens`. Omit the body or send `{}` to use defaults. Repeat the request to retry. |
| `GET /projects/:projectId/knowledge-bases/:knowledgeBaseId/documents/:documentVersionId/ingestion-runs` | Returns `200` with `uploadStatus: "uploaded"` and the 20 most recent runs, newest first. Call it while a POST is running or after reconnecting to check progress. The read marks expired runs as interrupted. |

To generate another set of vectors for the same document version, send `{ "embeddingModel": "text-embedding-3-large" }`. The API returns `400 INVALID_INGESTION_OPTIONS` for an unsupported model.

To override chunking, send both values, for example `{ "sizeTokens": 500, "overlapTokens": 100 }`. The defaults are 400 and 80. The values must be integers. The size must be between 1 and 8,191, and overlap must be between 0 and one less than the size. The API returns `400 INVALID_INGESTION_OPTIONS` before starting a run if the settings are invalid. A valid pair can still fail during chunking if the file needs more than 4,096 chunks or a complete character cannot fit.

Both routes return `404` for a missing or out-of-project version. The API runs up to two ingestion requests at a time per process and returns `429 INGESTION_BUSY` when both slots are occupied. [Ingestion lifecycle](../architecture/rag-pipeline.md#ingestion)

### Document inspection API

These read routes are under `/projects/:projectId/knowledge-bases/:knowledgeBaseId/documents/:documentVersionId`.

| Route | Response |
| --- | --- |
| `GET /content` | A `text` field that contains original UTF-8 text for TXT and Markdown, or extracted and normalized text for PDF. |
| `GET /ingestion-runs/:runId/chunks?offset=0` | Up to 25 saved chunks for the ready run, ordered by position. Each contains text, token count, and normalized byte and token offsets. The response includes the total and next offset. |

Deleted and out-of-scope versions return `404`. Requesting chunks from an unfinished or failed run returns `409`. The existing [ingestion history route](#document-ingestion-api) supplies the run IDs and settings for inspection.

### Retrieval testing API

Apply the [index migration](../../apps/api/drizzle/0007_create_index_versions.sql) and get at least one ready run ID from the [ingestion API](#document-ingestion-api). Publish an index with one ready run per document in the selected knowledge base.

```sh
curl --json "{\"ingestionRunIds\":[\"$INGESTION_RUN_ID\"]}" \
  "http://127.0.0.1:3001/projects/$PROJECT_ID/knowledge-bases/$KNOWLEDGE_BASE_ID/index-versions"
```

Publication derives the embedding model from the selected runs. It returns `409 INDEX_EMBEDDING_MISMATCH` when their models differ. It returns `201` for a new index or `200` when an equivalent index already exists. The response includes `indexVersionId`, `knowledgeBaseId`, `embeddingModel`, `dimensions`, `createdAt`, and `reused`. Save `indexVersionId` as `INDEX_VERSION_ID` for the search request.

`GET /projects/:projectId/knowledge-bases/:knowledgeBaseId/index-versions` lists published versions with their member settings and availability. Add `/candidates` to list eligible ready ingestion runs and their embedding models.

```sh
curl --json "{\"indexVersionId\":\"$INDEX_VERSION_ID\",\"query\":\"What is the return window?\",\"topK\":5}" \
  "http://127.0.0.1:3001/projects/$PROJECT_ID/retrieval/search"
```

Search accepts a nonblank `query`, an `indexVersionId`, an optional integer `topK` from 1 to 50 (default 5), and an optional inclusive `minSimilarity` from −1 to 1. It returns `200` with the index version ID and ranked `matches`, including chunk text, scores, filenames, version IDs, and offsets. A search with no qualifying chunks returns `matches: []`. Search uses the OpenAI Embeddings API and requires `OPENAI_API_KEY`. [Document embedding configuration](#document-embedding-configuration)

Both routes accept JSON and return `400` for invalid input and `415` for an unsupported request content type. An unknown or out-of-project index returns `404`. If a source in the selected index was deleted, search returns `409`. [Retrieval pipeline](../architecture/rag-pipeline.md#initial-query)

### Grounded answer API

Use a published index version and a project key with Embeddings and Responses Write permissions. The endpoint accepts the same request body as standalone retrieval. [Retrieval testing API](#retrieval-testing-api) · [OpenAI project API key settings](https://help.openai.com/en/articles/9186755-managing-projects-in-the-api-platform)

```sh
curl --json "{\"indexVersionId\":\"$INDEX_VERSION_ID\",\"query\":\"What is the return window?\",\"topK\":5}" \
  "http://127.0.0.1:3001/projects/$PROJECT_ID/generation/answer"
```

The response includes `indexVersionId`, the `prompt` ID and version, the budgeted `sources`, and `generation` with the answer, status, citations, and provider telemetry when generation runs. The service defaults to `gpt-6-luna` and permits up to 400 output tokens. [GPT-6 Luna model](https://developers.openai.com/api/docs/models/gpt-6-luna)

`sources` lists all passages sent to the model. `generation.citations` lists the passages it cited, with their chunk ID, document version ID, filename, and byte offsets. Source IDs such as `S2` identify passages within one request. An ID outside the supplied context invalidates the model response.

`generation.telemetry.inputTokens` and `outputTokens` come from the Responses API and measure the generation call. The adapter omits both counts when provider usage is missing or malformed. The context builder's token budget uses a separate local estimate. [OpenAI Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create)

`generation.telemetry.latencyMs` measures elapsed time from the first Responses attempt until the successful SDK response, including any retry wait. The API rounds it to the nearest millisecond. For end-to-end HTTP duration, use `durationMs` in the request log.

When usage matches a catalog rate, `generation.telemetry.estimatedCost` includes `amount`, `currency`, and `pricingVersion` for the generation call. When a rate is unavailable for the reported model, date, or service tier, the estimate is omitted. [Generation pricing](../architecture/rag-pipeline.md#initial-query)

`200` with `generation.status: "insufficient_evidence"` indicates that the selected sources could not support a full answer. When no passage reaches generation, `sources` and `citations` are empty and generation telemetry is absent. Cited partial guidance can accompany the insufficient-evidence status. A deleted source still invalidates the index with `409 INDEX_VERSION_UNAVAILABLE`.

| HTTP status | Generation error codes |
| --- | --- |
| `422` | `GENERATION_REFUSED` |
| `502` | `GENERATION_INVALID_RESPONSE`, `GENERATION_PROVIDER_ERROR` |
| `503` | `GENERATION_ACCESS_DENIED`, `GENERATION_QUOTA_EXCEEDED`, `GENERATION_RATE_LIMITED`, `GENERATION_UNAVAILABLE` |
| `504` | `GENERATION_TIMEOUT` |

### Document deletion API

| Method and route | Behavior |
| --- | --- |
| `DELETE /projects/:projectId/knowledge-bases/:knowledgeBaseId/documents/:documentId` | Soft-deletes all versions of the document and removes their stored content. |
| `DELETE /projects/:projectId/knowledge-bases/:knowledgeBaseId/documents/:documentId/versions/:documentVersionId` | Soft-deletes one version and removes its stored content. |

Both routes return `204` after cleanup and `404` for a missing or out-of-scope ID. A local file cleanup failure returns `500` with the version already marked deleted. Repeat the same DELETE to finish removing the file. Ingestion routes return `404` for deleted versions. [Document persistence model](../architecture/domain-model.md#implemented-document-persistence)
