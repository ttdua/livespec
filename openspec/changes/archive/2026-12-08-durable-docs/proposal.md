## Why

Agents must never write `specs/` files by hand (D3, superseded: SQLite is the source of truth and `specs/` is an export). No module stores durable docs yet, so the export, the `edit_spec_delta` tool, `spec-init` and the Specs view have nothing to build on. This change adds versioned doc records, per-change draft deltas, validation, deterministic rendering and spec locks.

## What Changes

- New package `@livespec/durable-docs` (module `workflow-core`): domain records for capability, requirement (with scenarios), product, constraints, glossary term and decision; each item is versioned, and old versions stay readable.
- Draft delta per change: add, change or remove an item; each operation records the item version it was based on.
- Validator over the docs with a delta applied: a requirement contains SHALL or MUST and has at least one scenario with WHEN and THEN lines; names are unique (requirements per capability, capabilities, glossary terms, decision numbers); glossary terms have a definition; a superseded decision names an existing successor.
- Deterministic renderer to `specs/` files (path and bytes) for the living docs, optionally with one change's delta applied.
- Spec locks under `specConcurrency`: `lock` (default) refuses a write to an item locked by another change and names the holder; `detect` reports items whose base version moved as conflicts.
- Apply on merge: a change's delta becomes new versions in one transaction, with `doc.version-created` events; discard on abandon. Both release the change's locks.
- Composition root: migrate the `docs` tables and bind the durable docs service.

## Capabilities

### New Capabilities

- `durable-docs`: versioned durable doc records, draft deltas, validation, deterministic rendering, spec locks and applying a delta on merge.

### Modified Capabilities

- `composition-root`: the composition root also migrates the `docs` module and binds the durable docs service.

## Impact

- New: `packages/durable-docs` (domain, ports, Kysely repository, in-memory fake, service), SQL tables `docs_items`, `docs_versions`, `docs_delta_ops`, `docs_locks`.
- Modified: `apps/web/src/lib/server/composition/{tokens,wire,compose}.ts`, `apps/web/package.json`, `tests/web/composition/*`.
- Uses from `domain-contracts`: `DocId`, `ChangeId`, `ProjectId`, `Result`, `DomainError`, `Clock`, `IdGenerator`, `Logger`, `Tracer`, the `doc.version-created` event. Uses `@livespec/store` (`transact`, `ModuleMigrations`).
- No new third-party dependency. Not included: committing the rendering to a branch (`specs-export`), MCP tools, starting records (`spec-init`), UI, the `specConcurrency` setting UI (`project-settings`), moving a change to `blocked`.
