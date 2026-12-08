# References and Search Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (references-search, sqlite-store, composition-root) and `design.md`.

**Goal:** References `{kind, id, version}` with chips, a per-project FTS5 trigram index kept in the same transaction as the items through store projectors, fuzzy tiered search with kind prefixes, and resolution that reports changed versions.

**Architecture:** `@livespec/store` gains projectors attached per database handle and run by `transact` before commit. New package `@livespec/references`: `domain/` (pure: kinds, reference text, chips, query parsing, fuzzy matching; root entry, browser-safe), `store/` (migrations, item index writer, search queries), `server/` (projector, item sources, search/resolve service; `./server` entry), `testing/` (fake item source). The web composition root migrates, attaches the projector and binds the service.

**Tech Stack:** Bun, TypeScript (strict), Kysely 0.29.9 on `bun:sqlite` (SQLite 3.43, FTS5 `trigram`), `bun:test`.

## Global Constraints

- Bun only; exact versions (`kysely` `0.29.9`, same as `packages/store`); `"license": "SEE LICENSE IN LICENSE.md"`, `"private": true`, `"type": "module"`; no new third-party dependency.
- `domain/` imports only `@livespec/contracts` and relative domain files; no `Date.now()`, `new Date()`, `Math.random()`, `Bun.`, `process.`. The root entry imports nothing from `kysely`, `bun:sqlite`, `node:*`, `@livespec/store`.
- `packages/*` never import `@livespec/di`; no `process.env` reads.
- Migration name `202612090000_references_create_tables`, module `references`.
- Business outcomes are `Result` with `DomainError`; only defects throw (a throwing item source is a defect and rolls back).
- Indexed text cap 32 000 characters; search limit default 20, clamped to 1..50.
- Gate: `bun run check` passes at the end of every task.

## Review Focus

1. Query containing FTS5 syntax (`"`, `*`, `NEAR`, `-`, `:` in the term) → no SQL error, treated as literal text (Task 4: `search("a\"b* NEAR")` resolves with `ok`, no throw).
2. Item id with `/`, `%`, `@`, `)` or non-ASCII (`é`) → format/parse round trip and chip extraction stay correct (Task 2 property-style table test over these ids).
3. Same item upserted twice in one unit (create then update events) → one row, last version wins, FTS row count 1 (Task 3 test).
4. Two projects with the same kind and item id → independent rows; remove in one leaves the other (Task 3 test).
5. Non-ASCII titles and case (`Équipe`, `ÉQUIPE`) → title matching uses `toLowerCase()` in TS only, never SQLite `lower()` (ASCII only); FTS5 trigram folds non-ASCII case for text (checked on Bun's SQLite) (Task 4 tests: `équipe` finds title `Équipe Retry`, and text containing `ÉQUIPE`).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `Projector<DB, E>` | new (`@livespec/store`) | `{ readonly name: string; project(trx: Transaction<DB>, events: readonly E[]): Promise<void> }` | yes |
| `attachProjectors` | new (`@livespec/store`) | `<DB, E>(db: Kysely<DB>, projectors: readonly Projector<NoInfer<DB>, E>[]) => void` — `DB` inferred from `db` only; appends to the handle's list (module `WeakMap<object, Projector<any, any>[]>`); a second `wireApp` on one store appends again, so tests wire each store once | yes |
| `transact` | modified (`@livespec/store`) | signature unchanged; after `work` resolves, if `events.length > 0`, awaits each attached projector of `db` in order with `(trx, events)` before commit | yes |
| `REFERENCE_KINDS`, `ReferenceKind` | new | `["change","capability","requirement","scenario","unit","request","finding","document","issue","pull-request","session"] as const` | yes |
| `KIND_PREFIXES` | new | `Readonly<Record<ReferenceKind, string>>` = `chg, cap, req, sc, u, rq, f, doc, is, pr, s` | yes |
| `kindOf` | new | `(nameOrPrefix: string) => ReferenceKind \| undefined` (case-insensitive) | yes |
| `Reference` | new | `Readonly<{ kind: ReferenceKind; id: string; version: number }>` | yes |
| `formatReference` | new | `(ref: Reference) => string` → `ref:<kind>/<encoded id>@<version>`; encodes every UTF-8 byte of chars outside `A-Za-z0-9-._~` as `%XX` (uppercase); a lone surrogate in the id is a defect and throws `Error("invalid reference id")` | yes |
| `parseReference` | new | `(text: string) => Result<Reference, DomainError<"invalid-reference">>`; regex `^ref:([a-z-]+)\/([^@\s]+)@([1-9]\d*)$`, kind must be a full kind name, id decoded with `decodeURIComponent` (failure → error), decoded id must pass `parseId` rule (1–200, no whitespace/control); version must be `Number.isSafeInteger` | yes |
| `Chip` | new | `Readonly<{ label: string; reference: Reference; start: number; end: number }>` (UTF-16 indices, `end` exclusive) | yes |
| `formatChip` | new | `(label: string, ref: Reference) => string` → `@[<label with \ and ] escaped>](<formatReference>)` | yes |
| `extractChips` | new | `(text: string) => readonly Chip[]`; regex `/@\[((?:\\.\|[^\]\\])*)\]\((ref:[^)\s]+)\)/g`, label unescaped with `\\(.)` → `$1`, skip matches whose reference does not parse | yes |
| `SearchQuery` | new | `Readonly<{ kind?: ReferenceKind; term: string; words: readonly string[] }>` | yes |
| `parseQuery` | new | `(raw: string) => SearchQuery` — leading `<x>:` with `kindOf(x)` defined sets `kind`; term trimmed and `toLowerCase()`d; words split on `/[^\p{L}\p{N}]+/u`, empties dropped | yes |
| `fuzzyTitleMatch` | new | `(words: readonly string[], title: string) => boolean` — every word: equal, prefix of, or (`word.length >= 3`) Damerau (OSA) distance ≤ 1 to some lowercased title word | yes |
| `ReferencesTables` | new | `{ reference_items: { id: Generated<number>; project_id: string; kind: string; item_id: string; version: number; title: string; path: string; text: string; state: string; open: number; updated_at: number }; reference_items_fts: { rowid: number; title: string; path: string; text: string } }`; `id integer primary key autoincrement`, `unique (project_id, kind, item_id)`; FTS `rowid` = `reference_items.id` (stable across `VACUUM`) | yes |
| `referencesMigrations` | new | `ModuleMigrations` `{ module: "references", migrations: { "202612090000_references_create_tables": … } }`; FTS: `create virtual table reference_items_fts using fts5(title, path, text, tokenize = 'trigram')` (regular FTS5 table, `rowid` set to `reference_items.id`) | yes |
| `IndexedItem` | new | `Readonly<{ kind: ReferenceKind; id: string; version: number; title: string; path: string; text: string; state: string; open: boolean; updatedAt: Date }>` | yes |
| `IndexOp` | new | `{ readonly op: "upsert"; readonly item: IndexedItem } \| { readonly op: "remove"; readonly kind: ReferenceKind; readonly id: string }` | yes |
| `ItemSource` | new | `Readonly<{ name: string; eventTypes: readonly EventType[]; read(trx: Transaction<any>, event: DomainEvent): Promise<readonly IndexOp[]> }>` — `trx` is the app's composed transaction; the source narrows it to its own tables | yes |
| `createReferencesProjector` | new | `<DB extends ReferencesTables>(sources: readonly ItemSource[]) => Projector<DB, DomainEvent>` named `references` (narrows `trx` to `Kysely<ReferencesTables>` with one documented cast, as `reposFor` does); source errors rethrown as `Error("item source <name> failed: <message>", { cause })` | yes |
| `upsertItem`, `removeItem` | new (store, internal) | `(db: Kysely<ReferencesTables>, projectId: ProjectId, item: IndexedItem) => Promise<void>`; `(db, projectId, kind, id) => Promise<void>` | no |
| `SearchResult` | new | `Readonly<{ kind: ReferenceKind; id: string; version: number; title: string; path: string; state: string; open: boolean; reference: string }>` | yes |
| `Resolution` | new | `{ status: "current" \| "changed"; referencedVersion: number; item: IndexedItem } \| { status: "missing"; referencedVersion: number }` | yes |
| `ReferenceSearch` | new | `{ search(projectId: ProjectId, query: string, options?: { limit?: number }): Promise<readonly SearchResult[]>; resolve(projectId: ProjectId, ref: Reference): Promise<Resolution>; resolveText(projectId: ProjectId, text: string): Promise<readonly { chip: Chip; resolution: Resolution }[]> }` | yes |
| `createReferenceSearch` | new | `(deps: { db: Kysely<ReferencesTables>; tracer: Tracer }) => ReferenceSearch` | yes |
| Span names | new | `references.search`, `references.resolve` (also for `resolveText`); attributes `project.id`, `reference.kind` (when a kind filter or single reference is given) | yes |
| `FakeItemSource` | new (`./testing`) | `fakeItemSource(name: string, map: Partial<Record<EventType, (e: DomainEvent) => readonly IndexOp[] \| Error>>) => ItemSource` (an `Error` value is thrown) | yes |
| `AppDatabase` | modified (web) | `OutboxTables & ForgeTables & ProjectsTables & ReferencesTables` | no |
| `ReferenceSearchToken` | new (web) | `token<ReferenceSearch>("ReferenceSearch")` | no |
| `AppAdapters` | modified (web) | adds `referenceSources?: readonly ItemSource[]` (default `[]`) | no |

---

## Task 1: Store projectors — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/store/src/projectors.ts`
- Modify: `packages/store/src/transaction.ts`, `packages/store/src/index.ts`, `packages/store/src/public-api.test.ts`
- Test: `packages/store/src/transaction.test.ts`

**Interfaces:**
- Produces: `Projector`, `attachProjectors`, `transact` behaviour (Contracts).

- [ ] **Step 1: Write failing tests in `transaction.test.ts`** (use `createTestStore` plus a test-only table `proj_rows(event text)` created with `sql` in the test):
  - `projectors run before commit`: projector inserts one row per event; unit records `e1`,`e2`; expect one call with `["e1","e2"]`, the call's `trx` equals the unit's `trx`, both rows stored.
  - `failing projector rolls back`: unit inserts a row, projector throws `boom`; expect rejection with that error, zero rows in both tables.
  - `no events, no projector call`: call count 0.
  - `attaching twice appends`: `attachProjectors(db,[A])`, `attachProjectors(db,[B])`; call order `["A","B"]`.
  - `projectors are per handle`: attach to store 1, run a unit on store 2 (second `createTestStore`); call count 0.
- [ ] **Step 2: Run** `bun test packages/store/src/transaction.test.ts` → FAIL (`attachProjectors` not exported).
- [ ] **Step 3: Implement** `projectors.ts` (`WeakMap`, `attachProjectors` — `NoInfer` is available, TypeScript is 6.0.3 — and internal `projectorsOf<DB, E>(db): readonly Projector<DB, E>[]` with one documented cast from the `any`-typed store), tests annotate projectors as `Projector<DB, string>`, then in `transact` after `const value = await work(uow)`: `if (events.length > 0) for (const p of projectorsOf(db)) await p.project(trx, events)`. Export both from `index.ts`; add them to `public-api.test.ts` expectations.
- [ ] **Step 4: Run** `bun test packages/store` → PASS; `bun run check` → PASS.
- [ ] **Step 5: Commit** `feat(store): run attached projectors inside transact before commit`.

---

## Task 2: References package and pure core — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/references/package.json` (deps `@livespec/contracts`, `@livespec/store`, `kysely` `0.29.9`; exports `.` → `src/index.ts`, `./server` → `src/server/index.ts`, `./testing` → `src/testing/index.ts`), `src/index.ts`, `src/server/index.ts` (empty export for now), `src/testing/index.ts` (empty), `src/domain/{kinds,reference,chips,query,fuzzy}.ts` with `.test.ts` siblings
- Create: `tests/repo/references-guard.test.ts`, `tests/repo/references-entries.test.ts`
- Modify: `bun.lock` (via `bun install`)

**Interfaces:**
- Produces: `REFERENCE_KINDS`, `KIND_PREFIXES`, `kindOf`, `Reference`, `formatReference`, `parseReference`, `Chip`, `formatChip`, `extractChips`, `SearchQuery`, `parseQuery`, `fuzzyTitleMatch` (Contracts), all from the root entry.

- [ ] **Step 1: Scaffold** from `packages/sample`, rename, `bun install`; write `references-entries.test.ts` (`kindOf("req") === "requirement"` via root; `./server` and `./testing` importable) and `references-guard.test.ts` modelled on `tests/repo/projects-guard.test.ts`: walk the static import graph from `packages/references/src/index.ts` (relative imports followed) and fail on `kysely`, `bun:sqlite`, `node:`, `@livespec/store`; `domain/` purity rules as in Global Constraints. Run → FAIL.
- [ ] **Step 2: Kinds tests** (`kinds.test.ts`): `kindOf("req")`, `kindOf("Requirement")` → `requirement`; `kindOf("widget")` → `undefined`; every kind maps from its own name and prefix; prefixes unique. Implement `kinds.ts`.
- [ ] **Step 3: Reference tests** (`reference.test.ts`): round trip `{requirement, "rate-limit/per-ip-cap", 3}` ↔ `ref:requirement/rate-limit%2Fper-ip-cap@3`; `{change,"a)b@c",1}` → `ref:change/a%29b%40c@1`; `ref:change/a%2fb@1` → id `a/b`; table round trip for ids `a/b`, `100%`, `x@y`, `p)q`, `équipe`; refused with `invalid-reference`: `ref:widget/x@1`, `ref:change/x@0`, `ref:change/x`, `ref:change/@2`, `ref:change/%E0%A4%A@1`, `ref:change/a%20b@1` (decoded whitespace), id of 201 chars, `ref:change/x@9007199254740993` (unsafe integer); `formatReference` with id `"\uD800"` throws. Implement `reference.ts` (encoder: `encodeURIComponent` then also `!'()*` → `%21 %27 %28 %29 %2A`).
- [ ] **Step 4: Chip tests** (`chips.test.ts`): spec scenarios "Chips are extracted in order" (labels, refs, and `text.slice(start,end)` equals the chip), "Label with brackets round-trips" (`a]b\c`), "Broken chip stays text" (`@[x](ref:change/c1) and @[y](ref:widget/w@1)` → `[]`). Implement `chips.ts`.
- [ ] **Step 5: Query and fuzzy tests**: `parseQuery("req:rate limit")` → `{kind:"requirement", term:"rate limit", words:["rate","limit"]}`; `parseQuery("todo: clean")` → no kind, term `todo: clean`; `parseQuery("chg:")` → kind `change`, term `""`, words `[]`. `fuzzyTitleMatch`: `["per","ip","cpa"]` vs `Per-IP cap` true; `["cahce"]` vs `Cache warmup` true; `["retry","header"]` vs `Retry headr` true; `["cache","zzz"]` vs `Cache warmup` false; `["re"]` vs `Retry-After header` true; `["ab"]` vs `ac` false (one-edit only for 3+ chars); `["équipe"]` vs `Équipe Retry` true. Implement `query.ts`, `fuzzy.ts` (OSA distance with early exit when length differs by > 1).
- [ ] **Step 6: Run** `bun test packages/references tests/repo` → PASS; `bun run check` → PASS.
- [ ] **Step 7: Commit** `feat(references): reference kinds, text format, chips and fuzzy matching`.

---

## Task 3: Index fed in the same transaction — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Hard
**Blocked by:** Task 1, Task 2

**Files:**
- Create: `packages/references/src/store/{schema,migrations,item-index}.ts`, `src/store/index.ts`, `src/server/projector.ts`, `src/server/item-source.ts` (types `IndexedItem`, `IndexOp`, `ItemSource`), `src/testing/fake-source.ts`
- Modify: `src/server/index.ts` (export `referencesMigrations`, `ReferencesTables`, `createReferencesProjector`, types), `src/testing/index.ts`
- Test: `src/store/migrations.test.ts`, `src/store/item-index.test.ts`, `src/server/projector.test.ts`

**Interfaces:**
- Consumes: `attachProjectors`, `Projector` (Task 1); `transact`, `createTestStore` (existing `@livespec/store`, `@livespec/store/testing`); `ReferenceKind` (Task 2).
- Produces: `ReferencesTables`, `referencesMigrations`, `IndexedItem`, `IndexOp`, `ItemSource`, `createReferencesProjector`, `fakeItemSource`, internal `upsertItem`/`removeItem`.

- [ ] **Step 1: Migration test**: after `createTestStore({ modules: [referencesMigrations] })`, `sqlite_master` has `reference_items` and `reference_items_fts`, and the FTS `sql` contains `trigram`. Run → FAIL; implement `schema.ts`, `migrations.ts`. Run → PASS.
- [ ] **Step 2: Item index tests** (`item-index.test.ts`): upsert then upsert again with version 2 → one row, version 2, one FTS row with new title; text of 40 000 chars stored as 32 000; remove absent → no error; same kind/id in projects `p1` and `p2` stay independent, removing in `p1` keeps `p2`; `open` stored as `1/0`, `updated_at` as epoch ms. Implement `item-index.ts`: upsert = `insert … on conflict (project_id, kind, item_id) do update … returning id`, then `delete from reference_items_fts where rowid = id` and insert the FTS row with `rowid = id`; remove = select `id`, delete both.
- [ ] **Step 3: Projector tests** (`projector.test.ts`, test store with `referencesMigrations` plus a test-only `items(id text)` table; `fakeItemSource`; `attachProjectors(db,[createReferencesProjector(sources)])`; events built with `idOf`):
  - `Fake source upserts an item`: `change.created` in `p1` → row in `p1` only.
  - `Index and item commit together`: unit inserts into `items`, records `change.created`; a second projector attached after reads `reference_items` through its `trx` and sees the row; after commit the row exists.
  - `Rolled-back unit leaves no index entry`: unit records event then throws → no row.
  - `Failing source rolls the unit back`: source `docs` returns `Error("x")` → `transact` rejects with message containing `item source docs failed`; neither `items` nor index rows exist.
  - `Removal drops the item`: later `change.abandoned` mapped to `remove` → row gone.
  - Order: two sources for one type apply in source order (second upsert wins); two events in one unit, create then update of the same item → one row, last version (Review Focus 3).
  Run → FAIL; implement `projector.ts`, `item-source.ts`, `fake-source.ts`. Run → PASS.
- [ ] **Step 4: Run** `bun run check` → PASS.
- [ ] **Step 5: Commit** `feat(references): search index fed by item sources in the same transaction`.

---

## Task 4: Search and resolution — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Hard
**Blocked by:** Task 3

**Files:**
- Create: `packages/references/src/store/search-queries.ts`, `src/server/ranking.ts` (`classifyTitle`, `bestTier`, `compareResults`, `clampLimit`, with `ranking.test.ts`), `src/server/search.ts`, `src/server/resolve.ts`, `src/server/reference-search.ts` (`createReferenceSearch` composing both with spans)
- Modify: `src/server/index.ts`
- Test: `src/server/search.test.ts`, `src/server/resolve.test.ts`, `src/server/reference-search.test.ts`, shared seeding helper `src/server/test-support.ts` (seeds via `upsertItem`)

**Interfaces:**
- Consumes: `parseQuery`, `fuzzyTitleMatch`, `formatReference`, `extractChips` (Task 2); `ReferencesTables`, `IndexedItem`, `upsertItem` (Task 3).
- Produces: `SearchResult`, `Resolution`, `ReferenceSearch`, `createReferenceSearch` (Contracts).

- [ ] **Step 1: Search tests** (`search.test.ts`), one per scenario: Typo finds the item (`per-ip cpa`); Every term word must match (`cache zzz` → `[]`); Other projects are invisible; Unrelated text returns nothing (`zebra`); Text match (`101st`); Transposition in a short title (`cahce`); Kind prefix filters (`req:rate limit`); Unknown prefix is part of the term (`todo: clean`); Empty term lists the kind (`chg:` → 2); Short term matches word prefixes (`u:re`); Exact title beats fuzzy (`cache warmup` order); Weak typo still beats text (`Retry headr` before `Notes`); Item appears once; Open and recent first (`chg:cache`, times 10:00/11:00, closed updated 12:00). Plus: limit 0 → 1 result max, limit 99 → at most 50, default 20 with 25 items; FTS syntax query `a"b* NEAR` → no throw (Review Focus 1); `équipe` finds title `Équipe Retry` and an item whose text contains `ÉQUIPE` (Review Focus 5); results carry `reference === formatReference({kind,id,version})`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement `search-queries.ts`**: `titlesOf(db, projectId, kind?)` → `{id,kind,item_id,version,title,path,state,open,updated_at}[]` (no `text`); `textMatches(db, projectId, kind, term)` → ids from `reference_items_fts match ?` with the term passed as one FTS phrase (`"` + term with `"` doubled + `"`), joined to `reference_items` on `reference_items_fts.rowid = reference_items.id` filtered by `project_id`/kind; skipped when `term.length < 3`. Rows whose stored `kind` is not a `ReferenceKind` (`kindOf` undefined) are skipped (only item sources write rows, and `IndexedItem.kind` is typed).
- [ ] **Step 4: Implement `ranking.ts` then `search.ts`.** `ranking.ts` (pure, unit-tested in `ranking.test.ts`): `classifyTitle(query: SearchQuery, title: string, path: string): 1 | 2 | undefined` (tier 1 `title.toLowerCase().includes(term)`; tier 2 `fuzzyTitleMatch`, or for terms < 3 chars a title or path word starting with the term); `bestTier(titleTier, inText: boolean): 1 | 2 | 3 | undefined`; `compareResults(a, b)` (tier, open desc, `updatedAt` desc, title); `clampLimit(limit?: number): number` (`min(50, max(1, limit ?? 20))`). `search.ts` `searchItems(db, projectId, raw, limit)` only orchestrates: parse, load titles, load FTS matches (they cover title, path and text), classify, sort, slice. `bestTier` keeps the lowest tier number, so an FTS hit never moves an item below its title tier.
- [ ] **Step 5: Resolve tests and implementation** (`resolve.test.ts`, `resolve.ts`): Stale reference reports the change (v2 ref, indexed v3 → `changed`, `referencedVersion` 2, item title/text new); Changed carries content, not a diff (result keys are exactly `status`, `referencedVersion`, `item`); Current reference; Missing item (never indexed, and removed); Message chips are resolved in order.
- [ ] **Step 6: Service tests and `reference-search.ts`** (`reference-search.test.ts`; `recordingTracer` duplicated as a ~20-line local helper, accepted: `@livespec/projects` does not export it and a shared helper is out of scope). Integration through the projector (`attachProjectors` + `fakeItemSource`): `search after commit finds the projected item` (unit records `change.created` → `search(p1, "per-ip")` returns it); `removed item is not searched or resolved` (later `change.abandoned` → `remove` → search `[]`, resolve `missing`). Spans: `req:cap` in `p1` → one `references.search` span `{ "project.id": "p1", "reference.kind": "requirement" }`; `resolve` → one `references.resolve` span with the reference's kind; `resolveText` with two chips → one `references.resolve` span without `reference.kind`.
- [ ] **Step 7: Run** `bun test packages/references` → PASS; `bun run check` → PASS.
- [ ] **Step 8: Commit** `feat(references): fuzzy tiered search and reference resolution`.

---

## Task 5: Composition root wiring — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4
**Difficulty:** Easy
**Blocked by:** Task 4

**Files:**
- Modify: `apps/web/src/lib/server/composition/{tokens,wire,compose}.ts`, `apps/web/package.json` (add `@livespec/references` `workspace:*`, then `bun install`), `bun.lock`, `tests/web/composition/wire.test.ts`, `tests/web/composition/compose.test.ts`

**Interfaces:**
- Consumes: `referencesMigrations`, `ReferencesTables`, `createReferencesProjector`, `createReferenceSearch`, `ItemSource` (`@livespec/references/server`), `fakeItemSource` (`./testing`), `attachProjectors` (store).
- Produces: `ReferenceSearchToken`, `AppAdapters.referenceSources`, `AppDatabase` (Contracts).

- [ ] **Step 1: Tests**: `wire.test.ts` — `MODULES` gains `referencesMigrations`; "container from fakes" also resolves `ReferenceSearchToken`; new test `wired item sources feed the index`: wire with `referenceSources: [fakeItemSource("fake", { "change.created": … upsert "Per-IP cap" })]`, run `transact(ts.db, clock, uow => uow.recordEvent(changeCreated))`, then `search(p1, "per-ip")` returns it. `compose.test.ts` — "container from AppConfig" asserts migration `202612090000_references_create_tables` is applied and `ReferenceSearchToken` resolves. Run → FAIL.
- [ ] **Step 2: Implement**: `tokens.ts` (`AppDatabase` adds `ReferencesTables`, `ReferenceSearchToken`); `wire.ts` (after binding the store: `attachProjectors(a.store, [createReferencesProjector<AppDatabase>(a.referenceSources ?? [])])`; bind `ReferenceSearchToken` as `singleton((r) => createReferenceSearch({ db: r.resolve(StoreToken), tracer: r.resolve(TracerToken) }))`); `compose.ts` migrate list adds `referencesMigrations`.
- [ ] **Step 3: Run** `bun test tests/web` → PASS; `bun run typecheck` → PASS (proves `attachProjectors(a.store, [createReferencesProjector<AppDatabase>(…)])` compiles with `Kysely<AppDatabase>`); `bun run check` → PASS.
- [ ] **Step 4: Commit** `feat(web): wire references index and search into the composition root`.

---

## Scenario → test

**references-search**
- Root entry is browser-safe → `tests/repo/references-guard.test.ts`
- Prefix and name identify the same kind → `kinds.test.ts`
- Unknown kind is refused → `kinds.test.ts`
- Round trip → `reference.test.ts`
- Reserved characters are encoded → `reference.test.ts`
- Lowercase escapes are decoded → `reference.test.ts`
- Malformed text is refused → `reference.test.ts`
- Chips are extracted in order → `chips.test.ts`
- Label with brackets round-trips → `chips.test.ts`
- Broken chip stays text → `chips.test.ts`
- Index tables exist after migration → `store/migrations.test.ts`
- Fake source upserts an item → `server/projector.test.ts`
- Index and item commit together → `server/projector.test.ts` (same-transaction read) and `server/reference-search.test.ts` `search after commit finds the projected item` (search after commit)
- Rolled-back unit leaves no index entry → `server/projector.test.ts`
- Failing source rolls the unit back → `server/projector.test.ts`
- Removal drops the item → `server/projector.test.ts` (row gone) and `server/reference-search.test.ts` `removed item is not searched or resolved`
- Typo finds the item → `server/search.test.ts`
- Every term word must match → `server/search.test.ts` (and `fuzzy.test.ts`)
- Other projects are invisible → `server/search.test.ts`
- Unrelated text returns nothing → `server/search.test.ts`
- Text match → `server/search.test.ts`
- Transposition in a short title → `server/search.test.ts` (and `fuzzy.test.ts`)
- Kind prefix filters → `server/search.test.ts`
- Unknown prefix is part of the term → `server/search.test.ts`
- Empty term lists the kind → `server/search.test.ts`
- Short term matches word prefixes → `server/search.test.ts`
- Exact title beats fuzzy → `server/search.test.ts`
- Weak typo still beats text → `server/search.test.ts`
- Item appears once → `server/search.test.ts`
- Open and recent first → `server/search.test.ts`
- Stale reference reports the change → `server/resolve.test.ts`
- Changed carries content, not a diff → `server/resolve.test.ts`
- Current reference → `server/resolve.test.ts`
- Missing item → `server/resolve.test.ts`
- Message chips are resolved in order → `server/resolve.test.ts`
- Search span → `server/reference-search.test.ts`

**sqlite-store**
- Committed work returns events, Committed work lists its new effects, Rolled-back work discards writes and events → existing `packages/store/src/transaction.test.ts` (unchanged)
- Projectors run before commit, Failing projector rolls back the unit, No events, no projector call, Attaching twice appends, Projectors are per handle → `packages/store/src/transaction.test.ts`

**composition-root**
- Container from AppConfig → `tests/web/composition/compose.test.ts` (extended)
- Wired item sources feed the index → `tests/web/composition/wire.test.ts`
- App settings default from the home directory, Settings reach the adapters, Store is closed last, Container from fakes, Tea config path reaches the forge services, No DSN binds the no-op tracer, DSN binds the Sentry adapters → existing tests in `tests/web/composition/` (unchanged; Container from fakes extended with `ReferenceSearchToken`)
