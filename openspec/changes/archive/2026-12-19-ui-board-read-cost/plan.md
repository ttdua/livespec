# Board Read Cost Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`ui-board`, `workflow-packs`, `shaping`) and `design.md`.

**Goal:** Each board read costs work bounded by the pinned pack versions and by the project's recorded change issues, not by installed pack versions or approved Shapings.

**Architecture:** `@livespec/packs` gains a batched `flows(versionIds)` read (one `where id in` query). `@livespec/shapings` gains a `shaping_change_issue` projection written in the approval unit and backfilled by migration; `changeIssues` reads it. The web board service chains `flows` on `listChanges`.

**Tech Stack:** Bun, TypeScript, Kysely over SQLite (`bun:sqlite`), `bun:test`.

## Global Constraints

- Bun only (`bun`, `bunx`); no new dependency; exact versions unchanged.
- Migration name `202612310000_shapings_change_issues` (rule `<YYYYMMDDHHmm>_<module>_<description>`, set `shapings`); it must sort after `202612300000_pools_orchestrator_providers`.
- `@livespec/shapings` runtime deps stay `@livespec/contracts`, `@livespec/store`, `kysely`.
- `phaseOrder`, `issuesByChange` and `PacksService.list()` keep their behaviour.
- TDD: failing test first in every task; `bun run check` green at the end of every task.
- No lint suppressions (they need an owner-approved `lint/exceptions.json` entry).

## Review Focus

1. A brief entry index in `outcome.created` that has no matching `brief.changes[index]` → backfill and write both skip it (test in Task 2 backfill).
2. Duplicate `(change, issue)` across two Shapings → no unique-constraint failure on approval (Task 2 "Two Shapings cover one change" on SQLite).
3. An approval rolled back after the projection write → no change issue left (Task 2 "every command writes in one transaction" with the table in `stateOf`).
4. Board with no started open change → still one `flows` call, given `[]` (Task 3).
5. Duplicate pinned version ids across rows → passed once (Task 3 pinned-ids scenario: two rows on `v2`).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `PinnedFlow` (packs) | new | `Readonly<{ id: string; number: number; phaseIds: readonly string[] }>` exported from `packages/packs/src/server/ports.ts` | yes (package export) |
| `PackRepository.flows` | new | `flows(ids: readonly string[]): Promise<readonly PinnedFlow[]>`; unknown ids absent; any order; `[]` without query for `[]` | yes |
| `PacksService.flows` | new | `flows(versionIds: readonly string[]): Promise<readonly PinnedFlow[]>`; dedupes ids; span `packs.flows`, attribute `pack.versions` = distinct id count (deviation, internal: uses `tracer.span` instead of `traced`, because `traced` wraps `Result`-returning reads and `flows` returns a plain array like `list`) | yes |
| `clearBoardData` table list | modified | adds `shaping_change_issue` before `shaping` | no |
| `ShapingChangeIssueTable` | new | `{ project_id: string; change_id: string; issue: number }`, primary key `(project_id, change_id, issue)`; added to `ShapingsTables` as `shaping_change_issue` | no (store schema) |
| migration `202612310000_shapings_change_issues` | new | creates the table, backfills per design D5 | no |
| `ShapingRepository.addChangeIssues` | new | `addChangeIssues(projectId: ProjectId, issues: ReadonlyMap<ChangeId, readonly number[]>): Promise<void>`; existing rows kept (insert or ignore) | yes (port) |
| `ShapingRepository.changeIssues` | new | `changeIssues(projectId: ProjectId): Promise<ReadonlyMap<ChangeId, readonly number[]>>`; one query, numbers ascending | yes (port) |
| `ShapingRepository.approvedBriefs` | modified (removed) | — | yes (port) |
| `pinnedVersionIds` | new | `pinnedVersionIds(rows: readonly ChangeRow[]): readonly string[]` in `apps/web/src/lib/features/board/domain/phase-order.ts`; distinct, first-seen order | no |
| `BoardServiceDeps.packs` | modified | `Pick<PacksService, "flows">` (was `"list"`) | no |

The board's `PinnedFlow` type in `phase-order.ts` is replaced by an import of the packs `PinnedFlow` (same shape).

---

## Task 1: Packs pinned flows read — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/packs/src/server/ports.ts` (`PinnedFlow`, `PackRepository.flows`)
- Modify: `packages/packs/src/store/pack-repository.ts`, `packages/packs/src/store/rows.ts` (manifest-only parse helper if needed)
- Modify: `packages/packs/src/fakes/repositories.ts`
- Modify: `packages/packs/src/testing/repository-contract.ts`
- Modify: `packages/packs/src/server/packs-service.ts`
- Test: `packages/packs/src/server/packs-service.test.ts`, `packages/packs/src/store/repositories.test.ts`

**Interfaces:**
- Produces: `PinnedFlow`, `PackRepository.flows`, `PacksService.flows` (see Contracts).

- [ ] **Step 1: Contract tests** in `describePackRepositoryContract`:
  - `flows returns the given versions' phase ids in flow order`: insert pack `p1`, versions `v1` (phases `define`, `build`), `v2` (`define`, `build`, `review`), `v3`; `flows(["v2", "v1"])` sorted by id equals `[{ id: "v1", number: 1, phaseIds: ["define", "build"] }, { id: "v2", number: 2, phaseIds: ["define", "build", "review"] }]`. Extend `versionOf` with an optional `phases: readonly string[]` argument building a valid manifest phase (`kind: "build"`, `gate: "self"`, `checks: []`, `skills: {}`, `subagents: []`, `fragments: {}`).
  - `flows omits unknown ids`: `flows(["v1", "nope"])` → only `v1`.
  - `flows of no id is empty`: `flows([])` → `[]`.
- [ ] **Step 2:** Run `bun test packages/packs/src/store/repositories.test.ts` → FAIL (`flows` missing).
- [ ] **Step 3: Implement** `flows` in the SQLite repository: return `[]` for empty input; one `selectFrom("workflow_pack_version").select(["id", "number", "manifest"]).where("id", "in", ids)`; parse `manifest` with the existing `manifestSchema` via `parseStoredJson`, map `phases[].id`. In the fake: filter `stored` by ids, map, copy.
- [ ] **Step 4:** Run the same test → PASS.
- [ ] **Step 5: Service tests** in `packs-service.test.ts` (titles carry the scenario names):
  - `Pinned flows read / Flows of the given versions`: install via `setupPacks` + `repo.insertVersion` for `v1`, `v2`, `v3`; `service.flows(["v2", "v1", "v2"])` has length 2 with `v1` and `v2` as above.
  - `Pinned flows read / Unknown version is absent`.
  - `Pinned flows read / One query for any number of versions`: wrap `repo` in a counting object (`flows` increments a counter, delegates) passed as `deps.repo`; 1 id and 20 ids each give exactly 1 `flows` call and 0 calls to `versions`/`version`/`list`; `flows([])` → `[]`.
  - `Traced pack commands / Pinned flows read is traced`: `flows(["v1", "v2"])` records span `packs.flows` with `pack.versions: 2`; `flows(["v1", "v1"])` records `pack.versions: 1`.
- [ ] **Step 6:** Run `bun test packages/packs` → FAIL.
- [ ] **Step 7: Implement** `PacksService.flows` with `traced(deps.tracer, "packs.flows", { "pack.versions": unique.length }, () => deps.repo.flows(unique))` where `unique = [...new Set(versionIds)]`.
- [ ] **Step 8:** Run `bun test packages/packs` → PASS; `bun run check` → PASS (the web board still uses `list`).
- [ ] **Step 9: Commit** `feat(packs): read the flows of given pack versions in one query`.

---

## Task 2: Shaping change issues projection — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5, 2.6
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Modify: `packages/shapings/src/store/schema.ts`, `packages/shapings/src/store/migrations.ts`, `packages/shapings/src/store/shaping-repository.ts`
- Modify: `packages/shapings/src/server/ports.ts`, `packages/shapings/src/server/approve.ts`, `packages/shapings/src/server/reads.ts`
- Modify: `packages/shapings/src/fakes/repository.ts`, `packages/shapings/src/testing/repository-contract.ts`
- Modify: `apps/web/src/lib/features/dev-fixture/server/fixture-reset.ts`; Test: `tests/web/dev-fixture/board-seed.test.ts`
- Test: `packages/shapings/src/store/repositories.test.ts`, `packages/shapings/src/store/migrations.test.ts` (create), `packages/shapings/src/server/reads.test.ts`, `packages/shapings/src/server/commands.test.ts`

**Interfaces:**
- Consumes: `issuesByChange` (`packages/shapings/src/domain/change-issues.ts`, unchanged).
- Produces: `ShapingChangeIssueTable`, `ShapingRepository.addChangeIssues`, `ShapingRepository.changeIssues`, migration (see Contracts).

- [ ] **Step 1: Contract tests** (replace the `approvedBriefs` test):
  - `change issues merge per change, ascending, per project`: `addChangeIssues(P1, {c1: [12, 9]})`, then `addChangeIssues(P1, {c1: [12, 14], c2: [3]})`, `addChangeIssues(P2, {c9: [1]})`; `changeIssues(P1)` equals `Map { c1 → [9, 12, 14], c2 → [3] }`; `changeIssues(P2)` has only `c9`; an empty map writes nothing.
- [ ] **Step 2:** Run `bun test packages/shapings/src/store` → FAIL.
- [ ] **Step 3: Implement** table in `schema.ts`, migration `202612310000_shapings_change_issues` (create table only for now), SQLite `addChangeIssues` (`insertInto(...).values(rows).onConflict(oc => oc.doNothing())`, skip when no row) and `changeIssues` (one select by `project_id`, ordered by `change_id`, `issue`, folded into a map); fake equivalent; remove `approvedBriefs` from port, both repositories and the contract, and any import left unused (`Brief`/`ShapingOutcome` in `ports.ts`, `storedId`/`rowToShaping` in `shaping-repository.ts` if unused) so `oxlint --deny-warnings` passes.
- [ ] **Step 4:** Run → PASS (`reads.ts` fails to compile until Step 7; do Steps 5-8 before running `bun run check`).
- [ ] **Step 5: Service tests** in `reads.test.ts`:
  - Keep the four existing `Change issues read / …` tests unchanged.
  - `Change issues read / Refused approval records no change issues`: a brief creating `rate-limit` covering #12, `hh.changes.refuseOn(0, "invalid-change")` (as the `change-refused` case in `commands.test.ts` does); approve → `change-refused`; `changeIssues(P1).size === 0`.
  - `Change issues read / Read does not parse briefs`: approve a brief creating a change covering #12, then `update shaping set brief = '{' where id = ?` on `hh.store.db`; `changeIssues(P1).get(created)` equals `[12]`.
  - The `Fixed number of queries` test stays and must still pass.
- [ ] **Step 6: Transaction test** in `commands.test.ts`: add `changeIssues: await hh.store.db.selectFrom("shaping_change_issue").selectAll().execute()` to `stateOf`; make the `approve` case's brief create a change covering an issue.
- [ ] **Step 7: Implement** in `approve.ts`: return `write: (repo) => repo.addChangeIssues(before.projectId, issuesByChange([{ brief, outcome }]))`, where `outcome` is the `ShapingOutcome` built in `prepareApproval`. In `reads.ts`: `changeIssues = (deps, projectId) => readRepo(deps).changeIssues(projectId)`.
- [ ] **Step 8:** Run `bun test packages/shapings` → PASS.
- [ ] **Step 9: Backfill test** `migrations.test.ts`, title `Shapings persistence / Existing approvals are backfilled`: open a store with `openStore` in a temp dir, run `migrateToLatest` with `storeMigrations` and a copy of `shapingsMigrations` limited to the migrations before `202612310000_shapings_change_issues`; insert through `sqliteShapingRepositories` (`insert` with a `shapingOf` fixture from `testing/repository-contract.ts`) Shapings A, B and C exactly as the spec scenario lists (A: brief entries 0 covers [12, 9] and 1 covers [30], outcome created only `{ id: rate-limit, index: 0 }`; B: amendments `rate-limit` [14] and `add-login` [], outcome amended both; C: declined with a brief entry covering [40]); migrate to latest with the full set; `changeIssues(P1)` equals `Map { rate-limit → [9, 12, 14] }`. Add a second assertion that the result equals `issuesByChange` over A and B.
- [ ] **Step 10:** Run → FAIL (table empty).
- [ ] **Step 11: Implement** the backfill in the migration (design D5): `insert or ignore into shaping_change_issue (project_id, change_id, issue)` from approved rows with a brief, two `select`s joined by `union`: created (`json_each(s.outcome, '$.created') c`, `json_each(json_extract(s.brief, '$.changes[' || json_extract(c.value, '$.index') || '].covers')) i`) and amended (`json_each(s.brief, '$.amendments') a`, `json_each(json_extract(a.value, '$.covers')) i`, `where json_extract(a.value, '$.changeId') in (select json_extract(m.value, '$.id') from json_each(s.outcome, '$.amended') m)`).
- [ ] **Step 12:** Run `bun test packages/shapings` → PASS.
- [ ] **Step 12a: Fixture reset.** Test in `tests/web/dev-fixture/board-seed.test.ts`: after approving a Shaping that records a change issue (or inserting a `shaping_change_issue` row directly), `clearBoardData(t.store.db)` leaves `shaping_change_issue` empty. Run → FAIL; add `"shaping_change_issue"` before `"shaping"` in the `clearBoardData` table list and mention it in its doc comment; Run → PASS. Then `bun run check` → PASS.
- [ ] **Step 13: Commit** `feat(shapings): store change issues as a projection written at approval`.

---

## Task 3: Board reads pinned flows only — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Normal
**Blocked by:** Task 1, Task 2 (added: both edit `tests/web/dev-fixture/board-seed.test.ts`)

**Files:**
- Modify: `apps/web/src/lib/features/board/domain/phase-order.ts`
- Modify: `apps/web/src/lib/features/board/server/board.service.ts`
- Modify: `tests/web/board/board-service.test.ts`, `tests/web/dev-fixture/board-seed.test.ts` (Task 2 also edits this file in a different test; run Task 3 after Task 2 merges or rebase), `tests/web/board/phase-order.test.ts`
- Test: `tests/web/board/phase-order.test.ts`

**Interfaces:**
- Consumes: `PacksService.flows`, `PinnedFlow` from Task 1.
- Produces: `pinnedVersionIds` (see Contracts).

- [ ] **Step 1: Domain test** `pinnedVersionIds`: rows started on `v2`, `v2`, `v1`, a closed row and a not-started row → `["v2", "v1"]`; no started row → `[]`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** implement next to `phaseOrder` reusing its started-row filter (extract `openStarted(rows)` shared by both). **Step 4:** Run → PASS.
- [ ] **Step 5: Service tests** in `board-service.test.ts`: the fake becomes `packs: Pick<PacksService, "flows">` recording each call's ids and returning flows filtered from a fixture list; `One and twenty rows` expects `{ listChanges: 1, listShapings: 1, changeIssues: 1, flows: 1 }`; new `Board read / Packs read names only the pinned versions` with rows `a`, `b` started on `v2`, `c` on `v1`, a closed row on `v0`, fixture flows `v0`…`v4`: one `flows` call with ids sorted equal `["v1", "v2"]`, and phase groups follow `v2` with the `v1`-only phase merged (assert group ids as the existing "groups follow a newer pinned version's flow" test does); `no started change still makes one flows call with no id`. Port the existing flow-order tests from `PackList` fixtures to `PinnedFlow[]` fixtures.
- [ ] **Step 6:** Run `bun test tests/web/board` → FAIL.
- [ ] **Step 7: Implement** D2 in `board.service.ts`; switch `phase-order.ts` to the packs `PinnedFlow` and re-export it (`export type { PinnedFlow } from "@livespec/packs"`) so `phase-order.test.ts` imports keep working (`@livespec/packs` is already a dependency of `apps/web`); update `tests/web/dev-fixture/board-seed.test.ts` to a `flows` fake that derives `PinnedFlow`s from its merged list (`packList` plus `twoReviewsList`) and filters by the given ids. `wire.ts` needs no change (`PacksToken` resolves the full service).
- [ ] **Step 8:** Run `bun test tests/web` → PASS; `bun run check` → PASS; `bun run test:journeys:replay` → PASS (board journeys unchanged: groups and request count are identical).
- [ ] **Step 9: Commit** `perf(web): board reads only the pinned pack versions' flows`.

---

## Scenario → test

- ui-board › One and twenty rows → `tests/web/board/board-service.test.ts` "Board read / One and twenty rows" (counts with `flows`) and existing journeys `board-changes`, `board-shapings` (request count)
- ui-board › Unknown project → existing `tests/e2e/board-actions.e2e.ts` `getBoard` 404 check (unchanged)
- ui-board › Packs read names only the pinned versions → `board-service.test.ts` "Board read / Packs read names only the pinned versions"
- workflow-packs › Flows of the given versions → `packs-service.test.ts` "Pinned flows read / Flows of the given versions" + contract test
- workflow-packs › Unknown version is absent → `packs-service.test.ts` "Pinned flows read / Unknown version is absent" + contract test
- workflow-packs › One query for any number of versions → `packs-service.test.ts` "Pinned flows read / One query for any number of versions"
- workflow-packs › Install is traced → existing test (unchanged)
- workflow-packs › Pinned flows read is traced → `packs-service.test.ts` "Traced pack commands / Pinned flows read is traced"
- shaping › Created and amended changes carry their issues → existing `reads.test.ts` test
- shaping › Two Shapings cover one change → existing `reads.test.ts` test (now exercises the conflict-ignore insert)
- shaping › Open and declined Shapings do not count → existing `reads.test.ts` test
- shaping › Fixed number of queries → existing `reads.test.ts` test
- shaping › Refused approval records no change issues → `reads.test.ts` new test
- shaping › Read does not parse briefs → `reads.test.ts` new test
- shaping › Restart keeps the Shaping → existing `commands.test.ts` restart test
- shaping › Rollback publishes nothing → existing `commands.test.ts` test
- shaping › Every command writes in one transaction → `commands.test.ts` describe block with `changeIssues` in `stateOf`
- shaping › Existing approvals are backfilled → `packages/shapings/src/store/migrations.test.ts`
