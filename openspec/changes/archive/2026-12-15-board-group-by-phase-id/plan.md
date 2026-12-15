# Board groups by phase id Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** The Changes board groups started, open changes by phase id in pinned-flow order, labelled by the title-cased id.

**Architecture:** A pure domain module `phase-order.ts` computes the label and the ordered phase ids from the rows and the pinned versions' phase ids. `changeGroups` takes that order. `createBoardService` reads the flows with one `PacksService.list()` call per board read and maps them to the domain shape (design D1–D3).

**Tech Stack:** TypeScript, SvelteKit 3 (remote functions), `bun:test`, e2e Army journeys.

**Global constraints:** Bun only; exact versions; no new dependency; `#lib` imports inside `apps/web`; English code and commits; TDD (failing test first); lint suppressions need an owner-approved `lint/exceptions.json` entry (none expected).

## Review Focus

- A phase id `closed` or `not-started` in a custom pack must not merge with the fixed groups → test in Task 1 (key `phase:closed`).
- Ids with repeated or edge separators (`review--2`, `-x`, `a_b`) → `phaseLabel` tests in Task 1.
- Open changes pinned to two versions with the same number from different packs cannot happen (pack switch guard). Rows pinned to versions missing from the list must still show → Task 1 test "A phase in no readable flow is still shown".
- Closed changes keep a pin; their version must not drive the order → Task 1 test: a closed row pinned to a newer version does not reorder the groups.
- The board read count must not grow with pinned versions → Task 1 board-service test with 1 and 20 rows asserts one `list` call.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `PinnedFlow` (`board/domain/phase-order.ts`) | new | `type PinnedFlow = Readonly<{ id: string; number: number; phaseIds: readonly string[] }>` (`id` is the pack version id) | no |
| `phaseLabel` | new | `function phaseLabel(id: string): string` | no |
| `phaseOrder` | new | `function phaseOrder(rows: readonly ChangeRow[], flows: readonly PinnedFlow[]): readonly string[]` | no |
| `changeGroups` | modified | `function changeGroups(rows: readonly ChangeRow[], issues: ReadonlyMap<ChangeId, readonly number[]>, order: readonly string[]): BoardGroup[]`; phase group key `phase:<id>` | no |
| `BoardServiceDeps` | modified | adds `packs: Pick<PacksService, "list">` | no |
| `BoardSeedPorts` | modified | adds `installPack(source: PackSource): Promise<void>` | no |
| `BOARD_SCENARIOS` | modified | adds `"two-reviews"` | no (dev fixture) |
| `twoReviewsPackSource` (`dev-fixture/server/fixture-pack.ts`) | new | `PackSource`; manifest `name: two-reviews`, phases `define`/`specify`/`human`, `build`/`build`/`self`, `review-1`/`review`/`self`, `review-2`/`review`/`self`, `ship`/`ship`/`human`, no checks, `main.required: [fixture-pack-skill]`, plus that skill file | no (dev fixture) |

---

## Task 1: Group changes by phase id — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `apps/web/src/lib/features/board/domain/phase-order.ts`, `tests/web/board/phase-order.test.ts`
- Modify: `apps/web/src/lib/features/board/domain/change-groups.ts`, `apps/web/src/lib/features/board/server/board.service.ts`, `apps/web/src/lib/server/composition/wire.ts`, `tests/web/board/change-groups.test.ts`, `tests/web/board/support.ts`, `tests/web/board/board-service.test.ts`, `tests/web/dev-fixture/board-seed.test.ts`

**Interfaces:** Produces `PinnedFlow`, `phaseLabel`, `phaseOrder`, the new `changeGroups` signature and `BoardServiceDeps.packs` (see Contracts).

- [ ] **Step 1: Failing tests in `tests/web/board/phase-order.test.ts`.**
  - `phaseLabel`: `"define"`→`"Define"`, `"review-1"`→`"Review 1"`, `"code_review"`→`"Code Review"`, `"review--2"`→`"Review 2"`, `"-"`→`"-"`.
  - `phaseOrder` with no open started rows → `[]`.
  - Newest version wins: rows pinned to v1 (`number: 1`, `define, build, ship`) and v2 (`number: 2`, `define, build, review-1, review-2, ship`) → `["define","build","review-1","review-2","ship"]`.
  - Older-only id keeps its place: v1 `define, build, audit, ship`, v2 `define, build, ship` → `["define","build","audit","ship"]`.
  - Several older-only ids keep their order: v1 `define, build, audit, sign-off, ship`, v2 `define, build, ship` → `["define","build","audit","sign-off","ship"]`.
  - Older-only first id: v1 `triage, define`, v2 `define` → `["triage","define"]`.
  - Unreadable newest: a row on `v3` (`number` unknown, not in flows) in `ship` and a row on v1 (`define, build, ship`) in `build` → `["define","build","ship"]`.
  - Unreadable: rows on `v9` (not in flows) in phases `legacy` and `alpha`, plus a row on v1 (`define, build`) in `build` → `["define","build","alpha","legacy"]`.
  - A closed row pinned to a newer version is ignored: closed on v2 (`ship, build`), started on v1 (`build, ship`) → `["build","ship"]`.
- [ ] **Step 2:** Run `bun test tests/web/board/phase-order.test.ts`; expect FAIL (module missing).
- [ ] **Step 3: Implement `phase-order.ts`** per design D2/D3 (`phaseLabel`: split on `/[-_]+/`, drop empty parts, capitalise, join with a space; return the id when no part is left). Only `state.stage === "started"` rows count.
- [ ] **Step 4:** Run the test; expect PASS.
- [ ] **Step 5: Update `tests/web/board/support.ts`.** The `started` variant of `Where` takes `phaseId?: string` and `versionId?: string`. The defaults are a phase id per kind (`specify`→`define`, else the kind) and `"v1"`. The test helper `bundledOrder = ["define","plan","build","review","ship"]` passes the order.
- [ ] **Step 6: Update `tests/web/board/change-groups.test.ts`.** Existing tests pass `bundledOrder` and keep their expected labels. New tests:
  - "Two phases of one kind are two groups": rows in `review-2` and `review-1`, order `["define","build","review-1","review-2","ship"]` → labels `["Review 1","Review 2"]`.
  - "A phase only in an older pinned version keeps its place": rows in `audit` and `ship`, order `["define","build","audit","ship"]` → `["Audit","Ship"]`.
  - "A phase in no readable flow is still shown": order `["build","legacy"]` → `["Build","Legacy"]`.
  - "Several phases only in an older pinned version keep their order": rows in `sign-off`, `audit`, `build`, order `["define","build","audit","sign-off","ship"]` → `["Build","Audit","Sign Off"]`.
  - "An unreadable newest version does not set the order": rows in `ship`, `build`, order `["define","build","ship"]` → `["Build","Ship"]`.
  - A phase id `closed` gives key `phase:closed`, distinct from `closed`.
- [ ] **Step 7:** Run `bun test tests/web/board/change-groups.test.ts`; expect FAIL.
- [ ] **Step 8: Change `changeGroups` to the new signature.** Groups are `Not started`, then one per `order` id (key `phase:<id>`, label `phaseLabel(id)`, open), then `Closed`. Delete `PHASE_LABEL` and the `PHASE_KINDS` import. Keep the empty-group filter.
- [ ] **Step 9:** Run the test; expect PASS.
- [ ] **Step 10: Board service tests.** In `board-service.test.ts`, add a counting `packs.list` fake. It returns one pack whose versions map the harness pin's version id to the bundled phases. Extend the 1/20-row test to `calls` `{ listChanges: 1, listShapings: 1, changeIssues: 1, list: 1 }`. In `board-seed.test.ts`, pass `packs` built from the `BUNDLED` flow under `PIN.versionId`. Add `"groups follow a newer pinned version's flow"`: `packs.list` returns versions `v1` (`build, ship`) and `v2` (`ship, build`). With a row started on the `v2` pin in `ship` and one on v1 in `build` (set through the fake `ChangeRow` list), expect labels `["Ship","Build"]`. Run them; expect FAIL.
- [ ] **Step 11: Wire the service.** Add `packs` to `createBoardService`; call `packs.list()` in the same `Promise.all`. Map `list.packs.flatMap(p => p.versions)` to `PinnedFlow` (`id`, `number`, `phaseIds: phases.map(ph => ph.id)`). Pass `phaseOrder(rows, flows)` to `changeGroups`. Add `packs: r.resolve(PacksToken)` in `wire.ts`.
- [ ] **Step 12:** Run `bun test tests/web/board tests/web/dev-fixture`, `bun run typecheck` and `bun run lint`; expect PASS.
- [ ] **Step 13: Commit** `feat(board): group changes by phase id in flow order`.

---

## Task 2: Two-reviews fixture and journey — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Modify: `apps/web/src/lib/features/dev-fixture/server/fixture-pack.ts`, `apps/web/src/lib/features/dev-fixture/server/board-seed-steps.ts`, `apps/web/src/lib/features/dev-fixture/server/board-seed-ports.ts`, `apps/web/src/lib/features/dev-fixture/server/board-seed.ts`, `apps/web/src/lib/features/dev-fixture/schemas/seed.ts`, `tests/web/dev-fixture/board-seed.test.ts`, `tests/journeys/board-changes.journey.ts`, `tests/journeys/support/seed.ts` (`BoardScenario` union), `tests/e2e/support/fixture.ts` (`BoardScenario` union)
- Create: new files under `.e2e/cache/` if recording produces any

**Interfaces:** Consumes the Task 1 board service. Produces `twoReviewsPackSource`, `BoardSeedPorts.installPack` and the `two-reviews` scenario.

- [ ] **Step 1: Failing seed test** in `board-seed.test.ts`: `"two-reviews: one change per review phase"`. The fake `installPack` records the source. For `"two-reviews"`, the fake `setWorkflowPack` sets the project pin to a `two-reviews` version (`number: 1`) whose flow has the Contracts phases; `packs.list` includes that version. Expect `labels(board.changes)` to be `["Review 1","Review 2"]` and seeded ids `review-one`, `review-two`.
- [ ] **Step 2:** Run it; expect FAIL (unknown scenario).
- [ ] **Step 3: Implement the scenario.**
  - Add `twoReviewsPackSource` (Contracts row; reuse the `fixture-pack-skill` text).
  - Add `"two-reviews"` to `BOARD_SCENARIOS` and to the `BoardScenario` unions in `tests/journeys/support/seed.ts` and `tests/e2e/support/fixture.ts`.
  - Add `installPack` to `BoardSeedPorts`. In `board-seed-ports.ts`, bind it to `scope.resolve(PacksToken).install(source)` and throw on `!ok`.
  - The scenario `twoReviews` installs the pack, calls `setWorkflowPack(projectId, "two-reviews")`, creates `review-one` and `review-two`, then calls `moveTo(review-one, "review-1")` and `moveTo(review-two, "review-2")`.
- [ ] **Step 4:** Run `bun test tests/web/dev-fixture`; expect PASS.
- [ ] **Step 5: Journey.** Add `test("Changes list groups / Two phases of one kind are two groups", …)` to `board-changes.journey.ts`: `seedBoard(browser, "two-reviews")`, open `/projects/<id>`, then expect `screen.getByText(/^(Not started|Define|Build|Review 1|Review 2|Ship|Closed) \(/)` to have text `["Review 1 (1)", "Review 2 (1)"]`.
- [ ] **Step 6: Record.** Run `bun run test:journeys --workers 1` (needs `E2E_MODEL_*` and `CHROME_HEADLESS_SHELL_PATH`). Then run the full `bun run test:journeys:replay`; expect PASS, including `settings-pack.journey.ts` after the new journey (the `two-reviews` pack stays installed in the shared store). If `settings-pack` goes `REPLAY_STALE`, re-record it with the pack installed and commit that cache too. If the model env is missing, stop and report; do not commit the journey without its cache.
- [ ] **Step 7:** Run `bun run check`; expect PASS.
- [ ] **Step 8: Commit** `test(board): two review phases journey` with any `.e2e/cache/` changes.

---

## Scenario → test

- Changes list groups / Groups in flow order → `tests/web/board/change-groups.test.ts` "Groups in flow order"; journey "Changes list groups / Groups in flow order"
- Changes list groups / A change without a spec delta stays in its phase group → `change-groups.test.ts` "A change without a spec delta stays in its phase group"; existing journey
- Changes list groups / Two phases of one kind are two groups → `change-groups.test.ts` "Two phases of one kind are two groups"; `board-seed.test.ts` "two-reviews"; journey "Changes list groups / Two phases of one kind are two groups"
- Changes list groups / A phase only in an older pinned version keeps its place → `phase-order.test.ts` "Older-only id keeps its place" and `change-groups.test.ts` same name
- Changes list groups / Several phases only in an older pinned version keep their order → `phase-order.test.ts` "Several older-only ids keep their order" and `change-groups.test.ts` same scenario name
- Changes list groups / An unreadable newest version does not set the order → `phase-order.test.ts` "Unreadable newest" and `change-groups.test.ts` same scenario name
- Changes list groups / A phase in no readable flow is still shown → `phase-order.test.ts` "Unreadable" and `change-groups.test.ts` same name
- Board read / One and twenty rows (unchanged requirement, read count) → `tests/web/board/board-service.test.ts` "One and twenty rows" (now includes `list: 1`)
