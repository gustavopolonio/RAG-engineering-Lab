# E01 — Project Foundation

**Phase** 1 · MVP

**Completion status** Complete. The local application foundation and project CRUD API are verified.

## Objective

Establish the application and development foundation and expose project management.

## Scope

Monorepo, local development services, application configuration, shared engineering checks, and project CRUD.

## Dependencies

[E00](epic-00-planning-and-poc.md).

## Tasks

- [x] **E01-01** Initialize the monorepo.
- [x] **E01-02** Configure pnpm workspaces.
- [x] **E01-03** Initialize Next.js application.
- [x] **E01-04** Initialize Express.js API.
- [x] **E01-05** Configure TypeScript.
- [x] **E01-06** Configure ESLint and Prettier.
- [x] **E01-07** Configure Docker Compose.
- [x] **E01-08** Configure PostgreSQL with pgvector.
- [x] **E01-09** Configure Drizzle ORM and migrations.
- [x] **E01-10** Configure environment variable validation.
- [x] **E01-11** Implement centralized error handling.
- [x] **E01-12** Configure structured logging.
- [x] **E01-13** Configure testing infrastructure.
- [x] **E01-14** Implement project CRUD operations.

The private [root package](../../../package.json) identifies the monorepo and pins pnpm. The [workspace manifest](../../../pnpm-workspace.yaml) discovers application and shared packages, with dependencies resolved in the root lockfile. The [foundation decision](../../architecture/decisions/0001-application-and-poc-boundaries.md) defines the application layout.

The [project routes](../setup.md#project-api) were verified in a disposable PostgreSQL database with the committed migration applied. The tests cover persisted creation, listing, renaming and deletion, invalid inputs, and missing projects.

## Acceptance criteria

- The pnpm workspace provides a Next.js web app and an Express API with TypeScript, linting, formatting, and tests configured.
- The local environment uses Docker Compose for PostgreSQL with pgvector and Drizzle-managed schema changes. Required configuration is validated.
- Project CRUD works. The API uses centralized error handling and structured logging.

## Expected deliverable

A functional application foundation with project management capabilities.

[Back to the roadmap](../roadmap.md)
