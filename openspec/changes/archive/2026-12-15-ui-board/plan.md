# Project Board Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`ui-board`, `change-lifecycle`, `shaping`) and `design.md`.

**Goal:** Replace the `Shapings` and `Changes` placeholders with live, grouped board lists that offer Start and Pause.

**Architecture:** Two small package reads are added: `ChangeRow.updatedAt` in `@livespec/changes` and `changeIssues` in `@livespec/shapings`. A `board` feature in `apps/web` assembles them into a grouped board through pure domain functions. Remote functions are thin adapters over a board service: one `getBoard` query, one `watchBoard` live token and two commands. Tests run through the dev fixture (fake main sessions, settable signals, a board seed).

**Tech Stack:** Bun, TypeScript, Kysely/SQLite, SvelteKit 3 remote functions (`query`, `query.live`, `command`), Svelte 5, Valibot, `bun test`, Playwright, e2e Army.

## Global Constraints

- Bun only; exact versions; no new dependency; no DB migration.
- Every remote argument has a Valibot schema; `.remote.ts` exports only remote functions and stays thin.
- No read per row: the board makes a fixed number of service reads and remote requests, whatever the row count.
- Use `#lib` imports in `apps/web`. Lint is strict in production code; any suppression needs a `lint/exceptions.json` entry and owner approval (ask first).
- Group labels, in order:
  - Changes: `Not started`, `Define`, `Plan`, `Build`, `Review`, `Ship`, `Closed`.
  - Shapings: `Waiting for you`, `Investigating`, `Discussing`, `Queued`, `Approved`, `Declined`.
  - Folded by default: `Closed`, `Approved`, `Declined`.
- Fixed copy:
  - Outcomes: `Shipped` and `Abandoned`.
  - Pending rows: `Starting…` and `Pausing…`.
  - Waiting dot label: "Waiting for you".
  - Empty views: "No changes yet." and "No Shapings yet.".
- Time format: `just now` under 1 minute, else `<n>m` under 60 minutes, else `<n>h` under 24 hours, else `<n>d`; always rounded down.
- Journeys: one per `WHEN the user …` scenario, titled `<Requirement> / <Scenario>`, using `agent.act` and `expect`, seeded only through `tests/journeys/support/seed.ts`; the recorded `.e2e/cache/` is committed.

## Review Focus

- **Same `updatedAt` for several rows:** the order falls back to name, so it must be deterministic. Owner: Task 3 (`orderRows` tie test).
- **A change whose pinned flow has no phase of a kind** (for example no `review`): that group must simply be absent. Owner: Task 3 (`changeGroups` empty kinds test).
- **A Start or Pause double-click while the command is in flight:** the optimistic override removes the action buttons, so there is no second call. Owner: Task 3 (`pending.test.ts`: `markPending` clears the row's actions).
- **The live stream reconnecting after a server restart:** the hook must still refresh on the first value after a reconnect. Owner: Task 3 (`isStale` first-value test).
- **A project id that parses but belongs to no project, used with Start:** the command must answer 404 and not 500. Owner: Task 4 (`board-actions.test.ts`).
- **A blocked row must name what blocks it:** a `dependency-not-merged` reason carries `changeId`, not a detail, so `statusLine` resolves the dependency name from the same `listChanges` rows (no extra read). Owner: Task 3 (`change-groups.test.ts` "blocked reason names the dependency").

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `ChangeRepository.lastStepAt` | new | `lastStepAt(projectId: ProjectId): Promise<ReadonlyMap<ChangeId, Date>>` (max `change_step.at` per change of the project) | no (package port) |
| `ChangeRow` | modified | `Omit<Change, "context"> & Readonly<{ status: DerivedStatus; updatedAt: Date }>` | yes (`@livespec/changes` export) |
| `ShapingRepository.approvedBriefs` | new | `approvedBriefs(projectId: ProjectId): Promise<readonly { id: ShapingId; brief: Brief; outcome: ShapingOutcome }[]>` (approved Shapings with a brief, by open time) | no (package port) |
| `issuesByChange` | new | `issuesByChange(entries: readonly { brief: Brief; outcome: ShapingOutcome }[]): ReadonlyMap<ChangeId, readonly number[]>` | no (domain) |
| `ShapingsService.changeIssues` | new | `changeIssues(projectId: ProjectId): Promise<ReadonlyMap<ChangeId, readonly number[]>>` | yes (`@livespec/shapings` export) |
| `BoardAction` | new | `"start" \| "pause"` | no |
| `BoardRow` | new | `{ kind: "change" \| "shaping"; id: string; name: string; refs: readonly string[]; waiting: boolean; status: string; reasons: readonly string[]; updatedAt: string /* ISO */; outcome?: "Shipped" \| "Abandoned"; actions: readonly BoardAction[]; pending?: "Starting…" \| "Pausing…" }` | no (remote payload) |
| `BoardGroup` | new | `{ key: string; label: string; folded: boolean; rows: readonly BoardRow[] }` | no |
| `Board` | new | `{ version: string /* event stamp of the project, read before the lists (internal deviation, D3) */; changes: readonly BoardGroup[]; shapings: readonly BoardGroup[] }` | no |
| `BoardService` | new | `{ read(projectId: ProjectId): Promise<Board>; version(projectId: ProjectId): Promise<string> }`, built by `createBoardService({ changes: Pick<ChangesService,"listChanges">, shapings: Pick<ShapingsService,"listShapings"\|"changeIssues">, stamps: Pick<BoardStamps,"stamp"> })` (internal deviation: stamp instead of package versions) | no |
| `BOARD_EVENTS` | new | `readonly EventType[]`: every `change.*`, `shaping.*`, `request.*` type, plus `session.created`, `session.ended`, `pull-request.checks-changed`, `verify.finished`, `unit.attempt-finished` | no |
| `runBoardAction` | new | `runBoardAction(deps: { projects: Pick<ProjectService,"get">; changes: Pick<ChangesService,"get"\|"start"\|"pause"> }, raw: { projectId: string; changeId: string }, action: BoardAction): Promise<Result<ProjectId, { status: 404 \| 409; message: string }>>` | no |
| `BoardStamps` / `BoardStampsToken` | new | `createBoardStamps(bus: EventBus, epoch: string): { stamp(projectId): string /* "<epoch>.<count>" */; dispose(): void }`, a singleton counting `BOARD_EVENTS` per project; the epoch is a per-process nonce, so a restart cannot collide with a held stamp; one counter both `getBoard` and the live token read (internal deviation, replaces the per-stream tick) | no |
| `boardTokens` | new | `boardTokens(service: Pick<BoardService,"version">, bus: EventBus, projectId: ProjectId, abort: AbortSignal): AsyncGenerator<string>`, yielding the stamp string, only when it changed (internal deviation: no tick) | no |
| `boardActionSchema` | new | Valibot `v.strictObject({ projectId: id, changeId: id })`, where `id` is a string of 1–200 characters with no whitespace or control characters (the same rule as `parseId`); `runBoardAction` still parses the ids. (Deviation, internal: tightened from `v.object` of plain strings in a user-approved follow-up, so malformed ids are refused at the schema.) | no |
| Remote `getBoard` | new | `query(projectIdSchema) → Board` | no (app-internal remote) |
| Remote `watchBoard` | new | `query.live(projectIdSchema) → string` token | no |
| Remote `startChange`, `pauseChange` | new | `command(boardActionSchema) → void`; 404 for an unknown project or a foreign change; 409 for a lifecycle refusal | no |
| `BoardToken` | new | `token<BoardService>("Board")` in `composition/tokens.ts`, bound as `singleton` | no |
| `AppAdapters.decorateBoardService` | new | `decorateBoardService?: (s: BoardService) => BoardService` (dev seam, like `decorateUsageReports`) | no |
| `UiAdapters` (compose.ts) | modified | gains `mainSessions?: MainSessions`, `statusSignals?: readonly StatusSignalSource[]`, `shapingSignals?: ShapingSignals`, `gateStatus?: GateStatus`, `decorateBoardService?: (s: BoardService) => BoardService`; `composeApp` passes each to the existing `AppAdapters`/`ShapingAdapters` key of the same name | no |
| Fixture commands | new | `seedBoard({ scenario: BoardScenario; count?: number }) → { projectId: string; ids: Record<string, string> }` with `BoardScenario = "flow-order" \| "phases-only" \| "closed" \| "ordering" \| "reasons" \| "actions" \| "shapings" \| "count" \| "missing-pack"`; `setBoardSignal({ projectId, changeId?, shapingId?, reasons: { code, detail? }[] }) → void`; `addBoardChange({ projectId, name }) → string` (creates a not-started change with a unique key); `boardCalls() → { reads: number; versions: number }` | no (dev only) |

---

## Task 1: Change list last update time — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/changes/src/server/ports.ts`, `packages/changes/src/store/change-repository.ts`, `packages/changes/src/fakes/repository.ts`, `packages/changes/src/testing/repository-contract.ts`, `packages/changes/src/server/reads.ts`, `packages/changes/src/server/changes-service.ts`
- Test: `packages/changes/src/server/reads.test.ts`

**Interfaces:**
- Produces: `ChangeRepository.lastStepAt` and `ChangeRow.updatedAt` (Contracts).

- [ ] **Step 1:** Add a contract case `"lastStepAt returns the latest step time per change of the project"`: two changes with steps at t1 < t2 and t3, plus a change of another project. Expect a map with exactly the two ids mapped to t2 and t3. Run `bun test packages/changes`; expect a FAIL (method missing).
- [ ] **Step 2:** Implement `lastStepAt` in the SQLite repository with one `selectFrom("change_step").innerJoin("change", …).select(["change_step.change_id", eb.fn.max("change_step.at")]).where(project).groupBy("change_step.change_id")`, and in the fake by scanning the stored steps. Run `bun test packages/changes`; expect a PASS.
- [ ] **Step 3:** In `reads.test.ts`, add `"Change list read / Last update time"`: with a fixed clock, create at 10:00, start at 10:05, pause at 10:20, and create a second change at 10:10. Expect `updatedAt` 10:20 and 10:10. Extend the "One call, every status" query-count test so it stays equal for 1 and 20 changes. Expect a FAIL.
- [ ] **Step 4:** Add `updatedAt: Date` to `ChangeRow`. In `listChanges`, add one `repo.lastStepAt(projectId)` call and set `updatedAt` from it, falling back to `createdAt`. Run `bun test packages/changes`; expect a PASS. Run `bun run typecheck` to check the new field compiles in `apps/web`.
- [ ] **Step 5:** Commit `feat(changes): add last update time to the change list`.

---

## Task 2: Change issues read — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/shapings/src/domain/change-issues.ts`, `packages/shapings/src/domain/change-issues.test.ts`
- Modify: `packages/shapings/src/server/ports.ts`, `packages/shapings/src/store/shaping-repository.ts`, `packages/shapings/src/fakes/repository.ts`, `packages/shapings/src/testing/repository-contract.ts`, `packages/shapings/src/server/reads.ts`, `packages/shapings/src/server/shapings-service.ts`, `packages/shapings/src/index.ts`
- Test: `packages/shapings/src/server/reads.test.ts`

**Interfaces:**
- Produces: `issuesByChange`, `ShapingRepository.approvedBriefs` and `ShapingsService.changeIssues` (Contracts).

- [ ] **Step 1:** Domain tests in `change-issues.test.ts`:
  - `created via index`: brief changes `[{covers:[12,9]}]`, outcome `created:[{id:c1,index:0}]` → `c1 → [9,12]`;
  - `amended via changeId`: `c2 → [10]`;
  - `entry without created change is skipped`;
  - `merges two Shapings, distinct and sorted`: `[12]` and `[12,14]` → `[12,14]`;
  - `empty covers adds no entry`.

  Run them; expect a FAIL.
- [ ] **Step 2:** Implement `issuesByChange` in `change-issues.ts`. Run it; expect a PASS.
- [ ] **Step 3:** Add a contract case: `approvedBriefs` returns approved Shapings only (an active one, a queued one and a declined one are excluded), with brief and outcome. Implement it in SQLite (one select on `stage = approved` and project) and in the fake. Run `bun test packages/shapings`; expect a PASS.
- [ ] **Step 4:** In `reads.test.ts`, add one test per scenario of "Change issues read", named `Change issues read / <Scenario>`: created and amended changes carry their issues; two Shapings cover one change; open and declined Shapings do not count; fixed number of queries (the counting repository from the existing "One call, every status" test, 1 versus 20 approved Shapings). Expect a FAIL.
- [ ] **Step 5:** Add `changeIssues` to the service as a traced read `shapings.changeIssues` with attribute `project.id`, implemented as `issuesByChange(await repo.approvedBriefs(projectId))`. Export it. Run `bun test packages/shapings`; expect a PASS.
- [ ] **Step 6:** Commit `feat(shapings): read the issues covered per change`.

---

## Task 3: Board domain — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4, 3.5
**Difficulty:** Normal
**Blocked by:** Task 1, Task 2

**Files:**
- Create: `apps/web/src/lib/features/board/domain/types.ts`, `domain/change-groups.ts`, `domain/shaping-groups.ts`, `domain/order.ts`, `domain/format.ts`, `domain/pending.ts`, `domain/stale.ts`
- Test: `tests/web/board/change-groups.test.ts`, `tests/web/board/shaping-groups.test.ts`, `tests/web/board/order.test.ts`, `tests/web/board/format.test.ts`, `tests/web/board/pending.test.ts`

**Interfaces:**
- Consumes: `ChangeRow` (with `updatedAt`) and `ShapingRow`, as type imports.
- Produces:
  - `BoardRow`, `BoardGroup` and `Board`;
  - `changeGroups(rows: readonly ChangeRow[], issues: ReadonlyMap<ChangeId, readonly number[]>): BoardGroup[]`;
  - `shapingGroups(rows: readonly ShapingRow[]): BoardGroup[]`;
  - `orderRows(rows: readonly BoardRow[]): BoardRow[]`;
  - `formatSince(updatedAt: string, now: number): string`;
  - `statusLine(reasons: readonly StatusReason[]): string[]` (one entry per reason: the detail when present, else the code in words);
  - `markPending(board: Board, changeId: string, action: BoardAction): Board`;
  - `isStale(boardVersion: string, token: string): boolean` (`token !== boardVersion`; internal deviation: no `previous`, no tick).

- [ ] **Step 1:** `change-groups.test.ts`, with one test per scenario plus extras:
  - "Groups in flow order" expects labels `["Not started","Define","Build","Closed"]` and counts of 1;
  - "A change without a spec delta stays in its phase group";
  - "Empty groups are hidden";
  - "Closed is folded" expects `folded` true only for Closed;
  - "Shipped and abandoned are told apart";
  - "Blocked change offers no Start" expects `actions` `[]`;
  - "ready offers start";
  - "started, not paused offers pause whatever its status" (waiting too);
  - "paused, not-started, closed offer no pause";
  - "issues of the change become `#n` refs";
  - "blocked reason names the dependency" (`dependency-not-merged` with `changeId` of `per-ip-cap` → `waits for per-ip-cap`);
  - "a flow without review has no Review group".

  Run `bun test tests/web/board`; expect a FAIL.
- [ ] **Step 2:** Implement `changeGroups` with a kind → label map `{ specify: "Define", plan: "Plan", build: "Build", review: "Review", ship: "Ship" }`. Rows are ordered by `orderRows`; `waiting` is `status === "waiting-for-you"`; `reasons` come from `statusLine`. Expect a PASS.
- [ ] **Step 3:** `shaping-groups.test.ts`: "Shapings grouped by status" (order, with `Declined` and `Approved` folded) and "Shaping row" (refs `["#12","chat"]`, status `investigating`, no actions). Implement `shapingGroups`. Expect a PASS.
- [ ] **Step 4:** `order.test.ts`: "Waiting rows come first" (`beta`, `gamma`, `alpha`) and "ties fall back to name". Implement `orderRows`. Expect a PASS.
- [ ] **Step 5:** `format.test.ts`: `formatSince` returns `just now` at 59 s, `59m` at 59 m 59 s, `1h` at 60 m, `23h` at 23 h 59 m and `1d` at 24 h. `pending.test.ts`: `markPending` sets `pending` to `Starting…` or `Pausing…` and clears `actions` on that row only. A further test covers `isStale`: a token is stale when it differs from the board's stamp (internal deviation: no tick, no `previous`). Implement all three. Expect a PASS.
- [ ] **Step 6:** Commit `feat(web): board grouping, ordering and row formatting`.

---

## Task 4: Board server service and remote functions — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4, 4.5, 4.6
**Difficulty:** Hard
**Blocked by:** Task 3

**Files:**
- Create: `apps/web/src/lib/features/board/server/board.service.ts`, `server/board-tokens.ts`, `server/board-actions.ts`, `server/board-guard.ts`, `schemas/board-action.schema.ts`, `remote/board.remote.ts`
- Modify: `apps/web/src/lib/server/composition/tokens.ts`, `apps/web/src/lib/server/composition/wire.ts`
- Test: `tests/web/board/board-service.test.ts`, `tests/web/board/board-tokens.test.ts`, `tests/web/board/board-actions.test.ts`, `tests/web/composition/wire.test.ts`

**Interfaces:**
- Consumes: Task 3 domain functions; `ChangesService`, `ShapingsService` and `ProjectService`.
- Produces: `BoardService`, `createBoardService`, `boardTokens`, `BOARD_EVENTS`, `runBoardAction`, `BoardToken`, `AppAdapters.decorateBoardService`, `boardActionSchema`, and the remotes `getBoard`, `watchBoard`, `startChange` and `pauseChange`.

- [ ] **Step 1:** `board-service.test.ts` builds the real `createChangesService` and `createShapingsService` over their in-memory fakes (`@livespec/changes/fakes`, `@livespec/shapings/fakes`), with spies counting `listChanges`, `listShapings` and `changeIssues`. Tests:
  - "Board read / One and twenty rows": 1 and 20 rows give one call each;
  - `read` returns `version`, the project's stamp `"<epoch>.<count>"` read before the lists (internal deviation, D3); the stamp is read before any list.

  Expect a FAIL. Implement `createBoardService` (the three reads in `Promise.all`, then `changeGroups` and `shapingGroups`). Expect a PASS.
- [ ] **Step 2:** `board-tokens.test.ts` uses `InMemoryEventBus` (`@livespec/contracts/fakes`) and a `version` spy, following `tests/web/specs/watch-specs.test.ts`:
  - the first token is the current stamp;
  - a `request.opened` of the project yields the next stamp, already counted; an event of another project yields nothing;
  - "Board live stream / Other project ignored": an event of another project makes no `version` read;
  - "Board live stream / Disconnect releases the subscription": after abort, publishing a project event makes no `version` read.

  Implement it with `liveValue` and `watchEvents(bus, BOARD_EVENTS, e => e.projectId === p)`. Expect a PASS.
- [ ] **Step 3:** `board-actions.test.ts`, over the real changes service with in-memory fakes and a projects fake:
  - a malformed project id or change id gives 404;
  - an unknown project gives 404;
  - "Board actions / Change of another project" gives 404 and the change stays not started;
  - a `pause` on a not-started change gives 409 with the service message;
  - a `start` of a ready change returns `ok(projectId)` and the change is started with actor `user`.

  Implement `runBoardAction`. Expect a PASS.
- [ ] **Step 4:** Bind `BoardToken` as a `singleton` in `wire.ts` from `ChangesToken` and `ShapingsToken`, applying `a.decorateBoardService` when set. Extend `wire.test.ts` with "resolves the board service from the app scope". Expect a PASS.
- [ ] **Step 5:** Write `board-guard.ts` and `board.remote.ts`.
  - `board-guard.ts`: `boardProject(raw, projects)` returns `ProjectId | null`, reusing the `specsProjectId` approach.
  - `getBoard`: `error(404, "Project not found")` when the guard returns null.
  - `watchBoard`: read `getRequestEvent().request.signal` before the first await, then `appScope()`.
  - `startChange` and `pauseChange` call `runBoardAction`. On failure they call `error(status, message)`. On success they call `void getBoard(projectId).refresh()`, then `await requested(watchBoard, LIVE_LIMIT).reconnectAll()` with `const LIVE_LIMIT = 1`.
- [ ] **Step 6:** Run `bun run typecheck` and `bun test tests/web`; expect a PASS. Commit `feat(web): board service and remote functions`.

---

## Task 5: Board UI — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4
**Difficulty:** Normal
**Blocked by:** Task 4

**Files:**
- Create:
  - `apps/web/src/lib/features/board/hooks/use-board.svelte.ts`
  - `components/BoardList.svelte`, `components/BoardGroup.svelte`, `components/BoardRow.svelte`, `components/StatusLine.svelte`
  - `apps/web/src/lib/features/board/index.ts`
  - `apps/web/src/routes/projects/[project]/changes/[change]/+page.svelte`
  - `apps/web/src/routes/projects/[project]/shapings/[shaping]/+page.svelte`
- Modify: `apps/web/src/routes/projects/[project]/+page.svelte`, `apps/web/src/routes/projects/[project]/shapings/+page.svelte`

**Interfaces:**
- Consumes: the Task 4 remotes, and Task 3 `isStale`, `markPending` and `formatSince`.
- Produces: `useBoard(id: () => string): { loaded(): Promise<Board>; now: number; error(changeId): string | undefined; start(changeId): Promise<void>; pause(changeId): Promise<void> }`, and `BoardList` props `{ projectId: string; groups: readonly BoardGroup[]; empty: string; board: BoardHook }`. (Deviation, internal: `kind` dropped. Rows already carry `kind`, so the prop was unused; found in Task 5 review.)

- [ ] **Step 1:** Read `svelte-coding-standards` and run the `svelte-code-writer` CLI checks on each new component.
- [ ] **Step 2:** Write `use-board.svelte.ts`, modelled on `use-specs.svelte.ts`.
  - It holds `$derived(getBoard(id()))` and `$derived(watchBoard(id()))`.
  - An `$effect` calls `getBoard(id()).refresh()` when `isStale(view.version, token)`.
  - It runs one `setInterval(60_000)` that updates `now`, cleared in the effect teardown.
  - `start` and `pause` call `startChange(...)` or `pauseChange(...)` with `.updates(getBoard(id()).withOverride(b => markPending(b, changeId, action)), watchBoard(id()))`, and store `error.message` per row on a rejection.
- [ ] **Step 3:** Write the components.
  - `BoardGroup` uses `<details open={!group.folded}>` with a `<summary>` of `{label} ({rows.length})`.
  - `BoardRow` is an `<a>` with `resolve("/projects/[project]/changes/[change]")` (or the Shaping path) wrapping the dot (`<span aria-label="Waiting for you">`), the name, refs, `StatusLine`, outcome, pending text and `formatSince`. `Start` and `Pause` are `<button>`s outside the `<a>`; a row error shows as `role="alert"` text.
  - `BoardList` shows the `empty` text when it has no groups.
- [ ] **Step 4:** The route pages render `BoardList` with `board.changes`, empty text "No changes yet." (and `board.shapings`, "No Shapings yet."); the detail routes render `ViewPlaceholder` with `view="Change"` or `view="Shaping"`.
- [ ] **Step 5:** Run `bun run typecheck`, `bun run lint` and `bun run format:check`; expect a PASS. Commit `feat(web): project board views`.

---

## Task 6: Dev fixture and seeds — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4
**Difficulty:** Hard
**Blocked by:** Task 4

**Files:**
- Create: `apps/web/src/lib/features/dev-fixture/server/fixture-sessions.ts`, `server/fixture-signals.ts`, `server/fixture-gates.ts`, `server/board-counter.ts`, `server/board-seed.ts`
- Modify:
  - `apps/web/src/lib/features/dev-fixture/server/handles.ts`
  - `apps/web/src/lib/features/dev-fixture/server/fixture-reset.ts`
  - `apps/web/src/lib/features/dev-fixture/remote/fixture.remote.ts`
  - `apps/web/src/lib/server/composition/compose.ts` (`UiAdapters` keys and the pass-through only; `AppAdapters` and `ShapingAdapters` already have `mainSessions`, `statusSignals`, `gateStatus` and `shapingSignals`)
  - `tests/journeys/support/seed.ts`, `tests/e2e/support/fixture.ts`, `tests/repo/journeys-check.ts` (`SEED_ALLOWED` += `seedBoard`)
- Test: `tests/web/dev-fixture/board-seed.test.ts`, `tests/web/dev-fixture/fixture-signals.test.ts`, `tests/web/dev-fixture/dev-adapters.test.ts`, `tests/web/composition/compose.test.ts`

**Interfaces:**
- Consumes:
  - `ChangesService` (`create`, `start`, `pause`, `nextPhase`, `recordMerge`, `abandon`);
  - `ShapingsService` (`open`, `recordFindings`, `submitBrief`, `approve`, `decline`);
  - `ProjectService.changeSettings`, `AppSettingsToken` and `StoreToken`.
- Produces: the fixture commands `seedBoard`, `setBoardSignal`, `addBoardChange` and `boardCalls`; the matching helpers; and the `UiAdapters` keys (Contracts).

- [ ] **Step 1:** `fixture-signals.test.ts`:
  - setting reasons for a change makes `signals(projectId)` return them;
  - setting a Shaping makes `pending(projectId)` contain it;
  - setting publishes one `request.opened` for the project.

  Then:
  - Implement `createFixtureSignals(bus)`.
  - `fixture-sessions.ts` returns `ok("fixture-session-<n>")` for `open` and `replace`, and no-ops for `interrupt` and `close`.
  - `fixture-gates.ts` `createFixtureGates(fallback: () => Promise<GateStatus>)` approves every phase of a change added with `approve(changeId)`, and defers to `fallback` otherwise. `handles.ts` passes `async () => gateStatusOf((await appScope()).resolve(RequestsToken))`. `gateStatusOf` is exported from `requests-adapters.ts`; it is resolved on first use because `devFixtureAdapters` runs before the scope exists. `clear()` empties the approvals.
  - `board-counter.ts` `countingBoard(service)` counts `read` and `version`.

  Expect a PASS.
- [ ] **Step 2:** Add the five `UiAdapters` keys and pass them through `composeApp`. Bind them in `devFixtureAdapters` only when `handles.active`. Extend `dev-adapters.test.ts` with "board fakes only with LIVESPEC_DEV_FIXTURE=1" and `compose.test.ts` with "passes ui session, signal, gate and board seams". Expect a PASS.
- [ ] **Step 3:** `board-seed.test.ts` runs over in-memory deps (the fakes of changes and shapings, an approving fixture gate). There is one test per variant; each creates exactly these rows (repository `acme/board-<scenario>`, idempotency key `board:<scenario>:<name>`).

  **Movement rules:**
  - To move a change to a phase, seed calls `start` then `nextPhase(…, "user")` with fixture gate approval. The bundled pack phases are `define → plan → build → review → ship`, and `define` needs no gate without a delta.
  - Merging is `nextPhase` to `ship`, then `recordMerge(id, "fixture-sha")`.

  **Variants:**
  - `flow-order`: `per-ip-cap` (not started), `search-index` (define), `auth-refresh` (build), `old-cache` (merged).
  - `phases-only`: `search-index` (define), `auth-refresh` (build).
  - `closed`: `old-cache` (merged), `dead-end` (abandoned).
  - `ordering`: `alpha`, `beta` and `gamma`, started (define) in that order, so `alpha` is updated first and `gamma` last on the real timeline. The seed waits until the clock has moved by at least 2 ms before each start, so no two rows share a time; the unit test uses a fake clock advanced between starts. `beta` gets an `open-request` signal, which does not change `updatedAt`.
  - `reasons`, in this order, because `approve` refuses amending a started change (`amend-not-allowed`) and `covers` must name an issue source:
    1. create `auth-refresh`;
    2. open Shaping `Auth` with issue source #15;
    3. submit a brief with only an amendment of `auth-refresh`, `covers: [15]` and a note;
    4. approve it as `user`;
    5. start then pause `auth-refresh`;
    6. set the signals `open-request` "Define gate to review" and `external-wait` "CI running".

    The seed test also checks `changeIssues` maps `auth-refresh` to `[15]`.
  - `actions`:
    - project `dependencyBlock` `start`;
    - `per-ip-cap` is ready;
    - `audit-log` depends on `old-dep`, which is not started;
    - `search-index` is started;
    - `auth-refresh` is started with an `open-request` signal.

    Because `old-dep` is not started, `audit-log` is blocked.
  - `shapings`: with the app limit raised to 5 through `AppSettingsToken`:
    - `Rate limits` (investigating; sources: issue #12 and a chat message);
    - `Login review` (in review, after one finding and a brief);
    - `Old idea` (declined).
  - `count` (with `count: n`): n not-started changes `bulk-<i>` and n Shapings `Bulk <i>`. The limit is not changed, so most Shapings stay `queued`; the request-count check needs rows, not active Shapings.
  - `missing-pack`: `per-ip-cap` (ready) on a project whose `projects.settings` JSON has `workflowPack` set to `missing-pack` by a dev-only store update. `changeSettings` cannot do it, because its pack guard refuses an uninstalled pack. The store update goes through a seed port `setWorkflowPack(projectId, packId)`; the unit test asserts the port was called, and the real refusal is checked in `board-actions.e2e.ts`.

  Implement `board-seed.ts`. Expect a PASS.
- [ ] **Step 4:** Extend `fixture-reset.ts`'s `clearStoredData`. Before removing projects, delete through the store (dev-only, as for `forge_connections`) every row of the changes and shapings migration sets, child tables first (steps, dependencies, sources, related issues, findings), then `change` and `shaping`, then their board and version rows, plus `store_effects` rows of kind `shaping.*`. Then clear the fixture signals and gate approvals. Request and input-queue rows of deleted changes have no foreign key and stay; no board read joins them. Add `tests/web/dev-fixture/board-seed.test.ts` "seeding `shapings` after a reset still yields an investigating `Rate limits`" and "reset clears fixture signals". Expect a PASS.
- [ ] **Step 5:** Add the Valibot-validated commands `seedBoard`, `setBoardSignal`, `addBoardChange` and `boardCalls` to `fixture.remote.ts`. Add the helpers to `tests/e2e/support/fixture.ts`, and only `seedBoard` to `tests/journeys/support/seed.ts`. Add `seedBoard` to `SEED_ALLOWED`. Run `bun run typecheck` and `bun test tests/repo/journeys.test.ts tests/web`. Commit `test(web): board dev fixture and seeds`.

---

## Task 7: Playwright technical checks — implements 7

**Covers:** 7.1, 7.2, 7.3
**Difficulty:** Normal
**Blocked by:** Task 5, Task 6

**Files:**
- Create: `tests/e2e/board-request-count.e2e.ts`, `tests/e2e/board-live.e2e.ts`, `tests/e2e/board-actions.e2e.ts`
- Uses (from Task 6): fixture helpers `resetFixture`, `seedBoard`, `setBoardSignal`, `addBoardChange` and `boardCalls` in `tests/e2e/support/fixture.ts`. Every test calls `resetFixture` before its seed.

- [ ] **Step 1:** `board-request-count.e2e.ts`: "Board read / One and twenty rows". Reuse `measureRequests` from `tests/e2e/support/request-count.ts` (its `serviceCalls` is `boardCalls().reads`) for `seedBoard({ scenario: "count", count: 1 })` and `count: 20` (the variant names the repository `board-count-<n>`), on `/projects/<id>` and `/projects/<id>/shapings`. Expect equal counts for each view.
- [ ] **Step 2:** `board-live.e2e.ts`:
  - "Board updates live / New waiting reason appears live" (`flow-order` seed; `setBoardSignal` on `auth-refresh` with `open-request`; the row gains the dot, with no reload);
  - "Board updates live / Created change appears live" (`addBoardChange` on the open project; `fresh-change` appears in `Not started`);
  - "Board live stream / Other project ignored" (`boardCalls().reads` and `.versions` stay the same after a signal on another project);
  - "Board live stream / Disconnect releases the subscription" (close the page, poll `boardCalls().versions` until it is stable over 3 samples, set a signal, and the count stays the same);
  - "Board actions / Single-flight refresh" (clicking Pause makes no separate `getBoard` request).
- [ ] **Step 3:** `board-actions.e2e.ts`:
  - "Start from the board / Refused start keeps the row" (`seedBoard({ scenario: "missing-pack" })`);
  - "Board actions / Change of another project" (call `startChange` with a foreign id through the page; expect a 404);
  - "Board read / Unknown project" (call `getBoard` with a valid but unknown project id through the page, like `getSpecsFailure`; expect 404 "Project not found");
  - "Time since the last update / Time advances without a request" (seed `phases-only`; read `search-index`'s `updatedAt`; `page.clock.install({ time: updatedAt + 59 min })` before opening; expect `59m`; `page.clock.runFor(60_000)`; expect `1h`, with no new remote request).
- [ ] **Step 4:** Run `bun run test:e2e` with `CHROME_HEADLESS_SHELL_PATH` set; expect a PASS. Commit `test(web): board live, request count and action checks`.

---

## Task 8: User journeys — implements 8

**Covers:** 8.1, 8.2, 8.3, 8.4
**Difficulty:** Normal
**Blocked by:** Task 5, Task 6

**Files:**
- Create: `tests/journeys/board-changes.journey.ts`, `tests/journeys/board-shapings.journey.ts`, `.e2e/cache/**` (recorded)
- Modify: `openspec/changes/ui-board/apply.md` (matrix; written by apply)

- [ ] **Step 1:** Read the `e2e-army-testing` skill. Write one `test("<Requirement> / <Scenario>")` per user scenario listed in the matrix below (journey rows).
  - Each test opens `/`, calls `resetFixture`, then `seedBoard({ scenario })` with the variant named in the matrix (`flow-order`, `phases-only`, `closed`, `ordering`, `reasons`, `actions`, `shapings`).
  - Actions go through `agent.act` (for example `agent.act("click Start on the row per-ip-cap")`), checks through `expect(screen…)`.
- [ ] **Step 2:** Run `bun test tests/repo/journeys.test.ts` (checks titles are known scenarios, used once, with allowed seeds; it does not prove coverage, the matrix below does); expect a PASS.
- [ ] **Step 3:** Record with `E2E_MODEL_*` exported and `bun run test:journeys --workers 1`, then `bun run test:journeys:replay`; expect a PASS. Commit the journeys and `.e2e/cache/` with `test(web): board user journeys`.
- [ ] **Step 4:** Run `bun run check`; expect a PASS.

---

## Scenario → test

**`ui-board`**
- Changes list groups / Groups in flow order → `tests/web/board/change-groups.test.ts` + journey `board-changes.journey.ts`
- Changes list groups / A change without a spec delta stays in its phase group → `change-groups.test.ts` + journey
- Board group display / Empty groups are hidden → `change-groups.test.ts` + journey
- Board group display / Closed is folded → `change-groups.test.ts` + journey
- Closed outcome / Shipped and abandoned are told apart → `change-groups.test.ts` + journey
- Shapings list groups / Shapings grouped by status → `tests/web/board/shaping-groups.test.ts` + journey `board-shapings.journey.ts`
- Board row content / Shaping row → `shaping-groups.test.ts` + journey `board-shapings.journey.ts`
- Change row details / Row shows every reason → `change-groups.test.ts` + journey
- Time since the last update / Time advances without a request → `tests/web/board/format.test.ts` + `tests/e2e/board-actions.e2e.ts`
- Board row links / Row opens the change page → journey
- Board row order / Waiting rows come first → `tests/web/board/order.test.ts` + journey
- Start from the board / User starts a ready change → journey
- Start from the board / Blocked change offers no Start → `change-groups.test.ts` + journey
- Start from the board / Refused start keeps the row → `tests/e2e/board-actions.e2e.ts`
- Pause from the board / User pauses a running change → journey
- Pause from the board / A waiting change can be paused → `change-groups.test.ts` + journey
- Board updates live / New waiting reason appears live → `tests/e2e/board-live.e2e.ts`
- Board updates live / Created change appears live → `board-live.e2e.ts`
- Board read / One and twenty rows → `tests/web/board/board-service.test.ts` + `tests/e2e/board-request-count.e2e.ts`
- Board read / Unknown project → `board-actions.e2e.ts`
- Board actions / Change of another project → `board-actions.e2e.ts`
- Board actions / Single-flight refresh → `board-live.e2e.ts`
- Board live stream / Other project ignored → `tests/web/board/board-tokens.test.ts` + `board-live.e2e.ts`
- Board live stream / Disconnect releases the subscription → `board-tokens.test.ts` + `board-live.e2e.ts`

**`change-lifecycle`**
- Change list read / One call, every status → `packages/changes/src/server/reads.test.ts`
- Change list read / Last update time → `reads.test.ts`

**`shaping`**
- Shapings service surface / Unknown Shaping, Blank decline reason, Blank change-request note → existing tests in `packages/shapings/src/server/commands.test.ts` (unchanged)
- Change issues read / Created and amended changes carry their issues → `packages/shapings/src/server/reads.test.ts` + `domain/change-issues.test.ts`
- Change issues read / Two Shapings cover one change → `reads.test.ts` + `change-issues.test.ts`
- Change issues read / Open and declined Shapings do not count → `reads.test.ts`
- Change issues read / Fixed number of queries → `reads.test.ts`
