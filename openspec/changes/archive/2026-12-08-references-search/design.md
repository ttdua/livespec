## Context

- `@livespec/store` `transact(db, clock, work)` runs one immediate transaction and returns recorded events after commit; services then call `publishAfterCommit` (`packages/projects/src/server/publish.ts`). Bus subscribers therefore run after commit and cannot satisfy "index updated in the same transaction".
- Domain events (`packages/contracts/src/events/catalog.ts`) carry ids only, e.g. `doc.version-created { docId, version }`; item content lives in the owning module's tables.
- Bun's SQLite is 3.43.2 and ships FTS5 with the `trigram` tokenizer (checked: `create virtual table … using fts5(…, tokenize="trigram")` works under `bun:sqlite`).
- Item kinds come from later changes; today only `projects` writes through `transact`, and a project is not a referenceable kind.
- Modules own their migrations (`ModuleMigrations`, name `<12 digits>_<module>_<snake>`) and are wired in `apps/web/src/lib/server/composition/{compose,wire,tokens}.ts`.

## Goals / Non-Goals

**Goals:**
- Reference value, text encoding and chip encoding usable on server and client.
- Per-project index kept consistent with item writes by construction.
- Typo-tolerant search with kind prefixes and open/recent ranking.
- Resolution with version-change detection.
- An extension point small enough that each later module adds one item source.

**Non-Goals:**
- Item sources for changes, docs, units, requests, findings, forge items, sessions (owned by their changes).
- The `@` picker UI (`ui-chat`) and the agent read tool (`mcp-tools-shaping`).
- Routing by the referenced item's state (orchestrator).
- Rebuilding the index from scratch for existing data (no data exists yet; a later module that backfills owns it).

## Decisions

### D1. Projectors attached to the database handle
`attachProjectors(db, projectors)` registers projectors for a Kysely instance (kept in a module-level `WeakMap`). `transact` looks them up for its `db` and, after `work` resolves and before commit, calls each in attach order with the transaction and all recorded events (skipped when none). Attaching again appends. A projector that throws rolls the whole unit back and the error propagates, like a throwing `work`.
- Why the handle, not a `transact` parameter: existing and future services keep calling `transact(deps.db, …)` unchanged; the composition root attaches once. No service can forget to index.
- Why before commit, after `work`: events are final then; projecting per `recordEvent` would see half-written units.
- Projector type: `Projector<DB, E> = { name: string; project(trx: Transaction<DB>, events: readonly E[]): Promise<void> }`; the references projector is typed with `DomainEvent`.

### D2. Item sources map events to index operations
`ItemSource = { name; eventTypes: readonly EventType[]; read(trx, event): Promise<readonly IndexOp[]> }`, where `IndexOp` is `upsert(IndexedItem)` or `remove({ kind, id })`. `IndexedItem = { kind, id, version, title, path, text, state, open, updatedAt }`; the project comes from `event.projectId`. The projector dispatches each event to the sources listing its type, in source order, and applies ops in order. The owning module reads its own tables through `trx`, so events stay id-only and the catalog does not change.
- Alternative rejected: fat events carrying title/text (catalog change in every module, duplicated content).

### D3. Reference format
- Kinds and prefixes (closed list, in `@livespec/references`): `change` `chg`, `capability` `cap`, `requirement` `req`, `scenario` `sc`, `unit` `u`, `request` `rq`, `finding` `f`, `document` `doc`, `issue` `is`, `pull-request` `pr`, `session` `s`. Prefixes match on the kind or its short form, case-insensitive (`req:` and `requirement:`).
- Id: the item's opaque id, same rule as `parseId` (1–200 chars, no whitespace or control characters). Version: positive integer chosen by the source (the item's own version, or a counter it keeps).
- Text form: `ref:<kind>/<id>@<version>`, every id character outside `A-Za-z0-9-._~` percent-encoded (so `(`, `)`, `@`, `/` never leak into chip syntax; `encodeURIComponent` alone is not enough); chip: `@[<label>](ref:…)` — markdown-link shaped so agents read it and renderers link it; `]` and `\` in the label are backslash-escaped. A malformed chip is plain text, never an error.
- Package entry `.` holds only pure code (format, chips, kinds, query parsing) so the web client can import it; `./server` holds store and service; `./testing` holds a fake item source.

### D4. Index storage
Migration `references` creates `reference_items` (`id integer primary key autoincrement`, unique `project_id, kind, item_id`; `version, title, path, text, state, open, updated_at`) and an FTS5 table `reference_items_fts(title, path, text, tokenize="trigram")` whose rowid equals `reference_items.id`; an explicit integer key keeps the link stable across `VACUUM`, unlike an implicit rowid. Upsert replaces both rows; remove deletes both. Indexed `text` is capped at 32 000 characters to bound index size. Table names avoid the SQL keyword `references`.

### D5. Search
`search(projectId, query, { limit })`, limit default 20, clamped to 1..50.
1. Parse an optional kind prefix; an unknown prefix stays in the term. The term is trimmed and lowercased; its words are split on non letters/digits.
2. Empty term: items of the kind (or all) in ranking order. Term shorter than 3 characters: only items with a title or path word starting with it, ranked as tier 2; steps 3–5 are skipped.
3. Tier 1, title contains the term: checked in the same title scan as tier 2.
4. Tier 2, typo match: every term word equals, starts, or (3+ chars) is one Damerau edit (substitution, insertion, deletion, adjacent transposition) from a title word. Computed in TypeScript over the titles of the project and kind, loaded without `text`. A trigram `MATCH` is not used here: a short transposed word (`cahce`) shares no trigram with `cache`.
5. Tier 3, path or text contains the term: FTS5 phrase `MATCH` on `path`/`text` (the trigram index makes it a substring match); always joined with `project_id` (and kind) before any limit, so other projects never crowd out results.
6. Sort by tier, then `open` desc, `updated_at` desc, title; take the limit. Each item appears once, in its best tier.
- Why tiers, not a numeric blend: the spec requires a weak typo title match to outrank an open, recent text-only match; tiers make that order exact and testable.
- Why a title scan in TS: titles are short and per project; a local workbench project holds thousands of items, not millions. Damerau ≤1 over words is cheap and needs no SQLite extension.
- Alternatives rejected: trigram Dice threshold (misses short transpositions, reviewer finding), `spellfix1` (not bundled), a fuzzy library (new dependency for ~40 lines).

### D6. Resolution
`resolve(projectId, reference)` returns `{ status: "current" | "changed", item, referencedVersion }` from the indexed snapshot, `changed` when the indexed version differs from the referenced one, or `{ status: "missing" }` when no row exists. `resolveText(projectId, text)` resolves every chip in a message in order. The index is the single read model for references; no per-kind resolver is needed. `changed` carries the current snapshot, not a diff: earlier snapshots are not kept (a later change may add history if a diff is needed).

### D7. Service and wiring
`createReferenceSearch({ db, tracer })` exposes `search`, `resolve`, `resolveText`, each in one `Tracer` span per call (`references.search`, `references.resolve`, also for a whole message) with attributes `project.id` and, when known, `reference.kind`. Chip ranges are JavaScript string indices (UTF-16). `wireApp` attaches `createReferencesProjector(a.referenceSources ?? [])` to the store and binds `ReferenceSearchToken`; `composeApp` adds `referencesMigrations`. The real source list is empty in this change; each owning change appends its source there.

## Risks / Trade-offs

- [A buggy item source blocks the write of its item] → intended for consistency; sources are tested through the fake item source in `./testing`, and the error names the source (`item source <name> failed`).
- [Typo tolerance is per word and one edit] → matches the acceptance criterion (one typo); words under 3 chars only prefix-match; documented limit.
- [Title scan grows with project size] → loads rows without `text` for one project and kind; revisit with a trigram prefilter if profiling shows a problem.
- [Projectors in a module-level `WeakMap` are global per handle] → only the composition root and tests attach; a fresh test store has none.
- [Index holds a snapshot, so resolution shows indexed text, not the source of truth] → updated in the same transaction, so they cannot diverge.

## Migration Plan

New tables only; the migration is additive. Rollback = revert the change; the tables are unused by anything else.

## Open Questions

None.
