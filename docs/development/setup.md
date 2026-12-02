# Local development setup

## Current state

The Phase 0 Markdown loader and chunker run locally. Setup for the remaining proof-of-concept stages and the application will be documented as they are implemented.

## Phase 0 requirements

Run the Markdown loader and chunker from the repository root. The command uses built-in TypeScript execution, enabled by default on the Node.js 22 line starting at 22.18.0, and was verified on Node.js 22.21.1. [Node.js TypeScript documentation](https://nodejs.org/download/release/v22.21.1/docs/api/typescript.html#type-stripping)

```sh
node poc/index.mts
```

The loader reads regular UTF-8 Markdown files directly inside [poc/knowledge-base](../../poc/knowledge-base/) in filename order and preserves the original filenames and text. The chunker defaults to 400 Unicode code points with 80 code points of overlap. Each chunk carries zero-based source offsets with an exclusive end. A partial final chunk is preserved. The command prints the document and chunk counts, chunking settings, and source ranges. Loading and chunking require only Node.js and the local files.

Install the proof of concept's development dependencies and run its strict TypeScript check from the repository root.

```sh
pnpm --dir poc install --frozen-lockfile
pnpm --dir poc run typecheck
```

The [local TypeScript configuration](../../poc/tsconfig.json) loads the Node.js 22 type declarations so the editor and compiler can resolve Node globals and built-in modules.

The end-to-end [terminal proof of concept](epics/epic-00-planning-and-poc.md) will also need PostgreSQL with pgvector and OpenAI API access to the selected embedding and generation models. Keep provider credentials and database connection details in local configuration outside source control.

## Phase 1 requirements

The [project foundation](epics/epic-01-project-foundation.md) introduces pnpm workspaces, Docker Compose, the web and API applications, Drizzle migrations, environment validation, and the lint, format, and test toolchain. Document supported versions, required settings and safe examples, database initialization, and verified commands for startup, tests, linting, and type checking as each becomes available. See the [technology stack](../architecture/tech-stack.md) for planned components.

Local services use loopback access by default. The [runtime decision](../architecture/decisions/0004-runtime-security-and-deployment.md) defines the data, execution, and access boundaries.
