## 1. Store: in-transaction projectors

Blocked by: none

- [x] 1.1 Add `Projector<DB, E>` and `attachProjectors(db, projectors)` (append per handle, `WeakMap`) in `packages/store/src/projectors.ts`; export them from `packages/store/src/index.ts` and cover them in `public-api.test.ts`
- [x] 1.2 Run attached projectors in `transact` (`packages/store/src/transaction.ts`) after `work`, before commit, in attach order, with all recorded events; skip when none; a throwing projector rolls back (tests in `transaction.test.ts`: before commit, rollback, no events, per handle, attaching twice appends)

## 2. References package and pure core

Blocked by: none

- [x] 2.1 Scaffold `packages/references` from `packages/sample` as `@livespec/references` with entries `.`, `./server`, `./testing`; add a repo guard test in `tests/repo/references-guard.test.ts` that the root entry imports nothing from `kysely`, `bun:sqlite`, `node:*` or `@livespec/store`
- [x] 2.2 Reference kinds and prefixes (`src/domain/kinds.ts`): closed list, case-insensitive lookup by name or prefix
- [x] 2.3 Reference value, `formatReference` and `parseReference` (`src/domain/reference.ts`) with strict percent-encoding and `invalid-reference` errors
- [x] 2.4 Chip encoding and `extractChips` (`src/domain/chips.ts`) with label escaping, UTF-16 ranges and broken chips left as text
- [x] 2.5 Query parsing (`src/domain/query.ts`): kind prefix, term, words; and fuzzy title matching (`src/domain/fuzzy.ts`): equal, prefix, Damerau distance ≤ 1 for words of 3+ characters

## 3. Search index fed in the same transaction

Blocked by: 1, 2

- [x] 3.1 `referencesMigrations` (`src/store/migrations.ts`, `src/store/schema.ts`): `reference_items` and FTS5 `reference_items_fts` with the trigram tokenizer; test that the tables exist with the tokenizer
- [x] 3.2 Item index writer (`src/store/item-index.ts`): upsert replaces the row and its FTS row, remove is idempotent, text capped at 32 000 characters
- [x] 3.3 `ItemSource`, `IndexOp`, `IndexedItem` types and `createReferencesProjector(sources)` (`src/server/projector.ts`): dispatch by event type in source order, project from `event.projectId`, wrap source errors with the source name
- [x] 3.4 Fake item source in `src/testing/fake-source.ts` (configurable event → ops) and integration tests through `transact` with `attachProjectors`: commit together (with a later projector reading the item), rollback, failing source, removal

## 4. Search and resolution service

Blocked by: 3

- [x] 4.1 Search queries (`src/store/search-queries.ts`): tier 1 title containment, title scan for tier 2, tier 3 FTS phrase match on path/text, short-term word prefixes, empty term, all filtered by project and kind
- [x] 4.2 `createReferenceSearch({ db, tracer })` `search` (`src/server/search.ts`): tiers, de-duplication, open/recent ordering, clamped limit, reference text in results; tests for every Fuzzy search, Fuzzy title matching, Kind prefixes and Search ranking scenario
- [x] 4.3 `resolve` and `resolveText` (`src/server/resolve.ts`): `current`, `changed` with referenced version, `missing`, message chips in order
- [x] 4.4 Spans `references.search` and `references.resolve` with `project.id` and `reference.kind`, tested with a recording tracer

## 5. Composition root wiring

Blocked by: 4

- [x] 5.1 Add `ReferencesTables` to `AppDatabase` and `ReferenceSearchToken` in `apps/web/src/lib/server/composition/tokens.ts`
- [x] 5.2 `wireApp` attaches `createReferencesProjector(a.referenceSources ?? [])` to the store and binds the reference search service; `composeApp` adds `referencesMigrations`
- [x] 5.3 Update `tests/web/composition/wire.test.ts` and `compose.test.ts`: references migrations applied, token resolves, wired fake source feeds the index
- [x] 5.4 Run `bun run check`
