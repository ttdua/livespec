# references-remote-ready Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Resolve many references and many messages' chips with at most one item query per reference kind.

**Architecture:** A store function `findItems` queries one kind by id list; `resolveReferences` groups, dedupes and maps back to input order; `resolveReference` and `resolveChips` are rebuilt on it; `ReferenceSearch` exposes `resolveMany` and `resolveTexts` in span `references.resolve-many`.

**Tech Stack:** TypeScript, Kysely, `bun:sqlite`, `bun test`.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `findItems` | new | `(db: Kysely<ReferencesTables>, projectId: ProjectId, kind: ReferenceKind, ids: readonly string[]) => Promise<readonly ItemRow[]>`; one query `kind = ? and item_id in (…)`; no query when `ids` is empty | no |
| `resolveReferences` | new | `(db, projectId, refs: readonly Reference[]) => Promise<readonly Resolution[]>`; input order, one result per input, at most one query per kind | no |
| `resolveChipsOf` | new | `(db, projectId, texts: readonly string[]) => Promise<readonly (readonly { chip: Chip; resolution: Resolution }[])[]>`; one `resolveReferences` call | no |
| `ReferenceSearch.resolveMany` | new | `(projectId: ProjectId, refs: readonly Reference[]) => Promise<readonly Resolution[]>` | yes |
| `ReferenceSearch.resolveTexts` | new | `(projectId: ProjectId, texts: readonly string[]) => Promise<readonly (readonly { chip: Chip; resolution: Resolution }[])[]>` | yes |
| span `references.resolve-many` | new | attributes `project.id`, `reference.count` (number) | yes |
| `resolveReference`, `resolveChips`, `ReferenceSearch.resolve`, `ReferenceSearch.resolveText` | modified (implementation only) | signatures and results unchanged | yes |

---

## Task 1: Batch store query and resolution — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Normal
**Blocked by:** none

Files: `packages/references/src/store/search-queries.ts`, `packages/references/src/server/resolve.ts`, `packages/references/src/server/resolve.test.ts`, `packages/references/src/server/test-support.ts` (query counter helper).

- [ ] **Step 1:** In `test-support.ts` add `countQueries(db)`: returns `{ db, count() }` using `db.withPlugin` with a `KyselyPlugin` whose `transformQuery` increments for `SelectQueryNode`.
- [ ] **Step 2:** Write failing tests in `resolve.test.ts`: 50 references of 3 kinds → `resolveReferences` runs ≤3 queries; mixed current/changed/missing with a duplicate equals `resolveReference` per reference in input order; `resolveChipsOf` of three texts of two kinds runs ≤2 queries and keeps chip order per text; empty input runs 0 queries. Run `bun test packages/references` → fail.
- [ ] **Step 3:** Add `findItems` to `search-queries.ts` and delete `findItem` (no caller remains after Step 4).
- [ ] **Step 4:** In `resolve.ts` extract `toResolution(row, ref)`; add `resolveReferences` (group by kind, dedupe ids, `Promise.all` per kind, map back by position); make `resolveReference` call it with one reference; split a pure `groupByKind(refs)` (group, dedupe) out of `resolveReferences`; add `resolveChipsOf`; make `resolveChips` call it with one text.
- [ ] **Step 5:** Run `bun test packages/references` → pass. Commit `feat(references): batch resolution by kind`.

---

## Task 2: Service API and tracing — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Easy
**Blocked by:** Task 1

Files: `packages/references/src/server/reference-search.ts`, `packages/references/src/server/reference-search.test.ts`.

- [ ] **Step 1:** Write failing tests in `reference-search.test.ts`: `resolveMany` of three references records one `references.resolve-many` span with `project.id` `p1` and `reference.count` 3; `resolveTexts` of one message with two chips records one `references.resolve-many` span with `reference.count` 2 and no `references.resolve` span; `resolveText` equals `resolveTexts` for one text and records exactly one `references.resolve` span.
- [ ] **Step 2:** Add `resolveMany` and `resolveTexts` to the `ReferenceSearch` type and `createReferenceSearch` (span `references.resolve-many`; `reference.count` set from the reference or chip count). Keep `resolve` and `resolveText` spans; `resolveText` calls `resolveChips` directly, not `resolveTexts`.
- [ ] **Step 3:** Run `bun run check` → pass. Commit `feat(references): resolveMany and resolveTexts`.

---

## Scenario → test

- Stale reference reports the change → existing `resolve.test.ts` "Stale reference reports the change"
- Changed carries content, not a diff → existing "Changed carries content, not a diff"
- Current reference → existing "Current reference"
- Missing item → existing "Missing item"
- Message chips are resolved in order → existing "Message chips are resolved in order"
- Many references use one query per kind → `resolve.test.ts` Task 1 Step 2 (50 refs, 3 kinds)
- Many results equal single results in input order → `resolve.test.ts` Task 1 Step 2 (mixed, duplicate)
- Many messages use one query per kind → `resolve.test.ts` Task 1 Step 2 (`resolveChipsOf`) and `reference-search.test.ts` `resolveTexts`
- Message resolution keeps its behaviour → `reference-search.test.ts` `resolveText` equals `resolveTexts`
- Empty input runs no query → `resolve.test.ts` Task 1 Step 2 (empty)
- Search span → existing `reference-search.test.ts` search span test
- Resolve-many span counts chips → `reference-search.test.ts` Task 2 Step 1
- Resolve-many span → `reference-search.test.ts` Task 2 Step 1
