## 1. Package scaffold and domain model

Blocked by: none

- [ ] 1.1 Scaffold `packages/durable-docs` (with `README.md` per the package precedent) (`@livespec/durable-docs`, exports `.` and `./testing`, depends on `@livespec/contracts`, `@livespec/store`, `kysely` 0.29.9) from `packages/sample`; run `bun install`
- [ ] 1.2 Domain types in `packages/durable-docs/src/domain/records.ts`: item kinds and contents (capability, requirement with scenarios, product, constraints, glossary term, decision), `DocItem`, `StoredContent`, `DeltaOp` (with `requirementBases`), `SpecConcurrency`, error codes (design D1–D3)
- [ ] 1.3 Content decoders per kind in `domain/decode.ts` (trust-boundary shape checks returning `invalid-op`) CRLF → LF normalisation of text fields and line-break rejection in single-line fields
- [ ] 1.4 `applyDelta(living, ops)` in `domain/apply-delta.ts`: docs with a delta applied (adds, changes, removes, capability cascade per D10b, decision numbers and successor resolution per D4), with tests

## 2. Validator

Blocked by: 1

- [ ] 2.1 `validate(docs)` in `domain/validate.ts`: requirement rules (whole upper-case SHALL/MUST, ≥1 scenario, WHEN and THEN lines, unique names per capability) with codes, path and item id, sorted output
- [ ] 2.2 Name and reference rules: empty names, duplicate capability names, case-insensitive duplicate glossary terms, empty definitions, duplicate decision numbers, missing successor, more than one product or constraints, orphan requirement
- [ ] 2.3 Tests covering the "Requirement validation", "Name and reference validation" scenarios

## 3. Deterministic renderer

Blocked by: 1

- [ ] 3.1 `render(docs)` in `domain/render.ts` producing `RenderedFile[]` sorted by path, per the `Rendered file formats` contract (capability spec, product, constraints, glossary, decisions with slug rule)
- [ ] 3.2 Fixtures under `packages/durable-docs/src/domain/fixtures/` (`rate-limit.spec.md`, decision file) and byte-exact tests; determinism tests (render twice, shuffled insertion order, CRLF input)

## 4. Lock rules and conflict detection

Blocked by: 1

- [ ] 4.1 `locksFor(op, living)` in `domain/locks.ts`: lock keys and scope per op (requirement, capability header, whole capability for rename/removal, glossary term, decision, product/constraints project keys) per design D7
- [ ] 4.2 `lockHolder(held, wanted, changeId)`: holder of a conflicting lock, including whole-capability vs header/requirement in both directions; own locks never conflict
- [ ] 4.3 `findConflicts(ops, current)` in `domain/conflicts.ts`: base version vs current version, including removed items and capability-removal `requirementBases`
- [ ] 4.4 Unit tests for the "Lock granularity" and "Conflict detection in detect mode" scenarios at the domain level

## 5. Repository port, SQLite adapter and in-memory fake

Blocked by: 1

- [ ] 5.1 `DocsRepository` / `DocsTx` ports and `SpecConcurrencySource` port in `src/ports.ts` (design D8, D9)
- [ ] 5.2 `docsMigrations` (module `docs`, migration `202612070200_docs_create_tables`) and `DocsTables` in `src/store/schema.ts` (design D11)
- [ ] 5.3 Kysely `createDocsRepository(db, clock)` in `src/store/docs-repository.ts` using `transact`; canonical JSON content encoding
- [ ] 5.4 `InMemoryDocsRepository` (copy-on-write transactions, serialised), `fixedSpecConcurrency` and `recordingLogger` in `src/testing.ts`
- [ ] 5.5 Shared repository contract suite in `packages/durable-docs/test/repository-contract.ts` (forge precedent) run against both repositories, plus migration-after-forge test and fault-injection rollback test

## 6. DurableDocs service

Blocked by: 2, 3, 4, 5

- [ ] 6.1 `createDurableDocs(deps)` in `src/services/durable-docs.ts`: `living`, `preview`, `history` (project-scoped), `delta`, `locks`, `validate`, `render`, `conflicts` (design D10)
- [ ] 6.2 `writeDelta` split into `checks.ts`, `merge-op.ts`, `cascade.ts` orchestrated by `write-delta.ts`: every check (shape, `invalid-op`, locks in `lock` mode) before the first write, then op merge (D3) and cascade (D10b), atomically
- [ ] 6.3 `applyOnMerge` (conflicts → validity → versions, decision numbering, delete ops and locks, `doc.version-created` events) and `discard`
- [ ] 6.4 `Tracer` spans and `Logger` entries for refusals and applies
- [ ] 6.5 Service tests for every remaining `durable-docs` scenario (records, versions, delta, write validation, lock lifetime, apply, refused apply, render after merge equals preview), run against both repositories
- [ ] 6.6 Barrel exports in `src/index.ts` and `src/testing.ts`

## 7. Composition root wiring

Blocked by: 6

- [ ] 7.1 Add `DurableDocsToken`, extend `AppDatabase` with `DocsTables` in `apps/web/src/lib/server/composition/tokens.ts`; add `@livespec/durable-docs` to `apps/web/package.json`
- [ ] 7.2 `wireApp` binds the durable docs service as an app singleton with the SQLite repository and `fixedSpecConcurrency("lock")`; `composeApp` migrates `[storeMigrations, forgeMigrations, docsMigrations]`
- [ ] 7.3 Update `tests/web/composition/wire.test.ts` and `compose.test.ts` for the composition-root scenarios (docs migration applied, token resolves, "Durable docs service uses the app store")
- [ ] 7.4 Run `bun run check` and fix every failure
