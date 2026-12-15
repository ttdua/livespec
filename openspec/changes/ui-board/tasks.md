## 1. Change list last update time (`change-lifecycle`)

Blocked by: none

- [x] 1.1 Add `lastStepAt(projectId)` to `ChangeRepository` (`packages/changes/src/server/ports.ts`) with a failing case in the repository contract suite (`packages/changes/src/testing/repository-contract.ts`): one `max(at)` per change of the project
- [x] 1.2 Implement it in the SQLite repository (`packages/changes/src/store/change-repository.ts`) and the in-memory fake (`packages/changes/src/fakes/repository.ts`); both pass the contract suite
- [x] 1.3 Add `updatedAt` to `ChangeRow` and set it in `listChanges` (`packages/changes/src/server/reads.ts`), falling back to `createdAt`; tests for scenario "Last update time" and the unchanged query count of "One call, every status"

## 2. Change issues read (`shaping`)

Blocked by: none

- [x] 2.1 Pure `issuesByChange(entries)` (each entry a brief and its outcome) in `packages/shapings/src/domain/` with tests: created via `index`, amended via `changeId`, skipped brief entries, merged, distinct, sorted
- [x] 2.2 Add `approvedBriefs(projectId)` to `ShapingRepository`, the SQLite repository and the in-memory fake, covered by the repository contract suite
- [x] 2.3 Add `changeIssues(projectId)` to `ShapingsService` (traced `shapings.changeIssues`) with tests for the scenarios of "Change issues read": created and amended, two Shapings, open and declined do not count, fixed number of queries

## 3. Board domain (pure)

Blocked by: 1, 2

- [x] 3.1 `apps/web/src/lib/features/board/domain/types.ts`: `BoardRow`, `BoardGroup`, `Board`, `BoardAction` (plain, serialisable)
- [x] 3.2 `changeGroups(rows, issues)`: Not started → phase kinds in flow order → Closed, empty groups dropped, fold flags, outcome `Shipped`/`Abandoned`, actions `start` (ready) and `pause` (started, open, not paused); tests per scenario of "Changes list groups", "Board group display", "Closed outcome", "Start from the board", "Pause from the board"
- [x] 3.3 `shapingGroups(rows)`: status groups in order, `Approved`/`Declined` folded, references from sources; tests for "Shapings list groups" and "Board row content"
- [x] 3.4 `orderRows`: waiting first, newest update, then name; test "Waiting rows come first"
- [x] 3.5 `formatSince(updatedAt, now)` with boundary tests (59s, 59m→1h, 23h→1d); `statusLine(reasons)` text; `markPending(board, changeId, action)` for the optimistic override

## 4. Board server service and remote functions

Blocked by: 3

- [x] 4.1 `server/board.service.ts` `createBoardService({ changes, shapings })` with `read(projectId)` (one `listChanges`, one `listShapings`, one `changeIssues`) and `version(projectId)`; tests over the real `createChangesService` and `createShapingsService` with their in-memory fakes, asserting one call each for 1 and 20 rows
- [x] 4.2 `server/board-tokens.ts`: `boardTokens(service, bus, projectId, abort)` over `liveValue` and `watchEvents` with the event list of "Board updates live" and a per-project event stamp (`board-stamps.ts`, epoch-qualified, replacing the per-stream tick); tests: token moves on a `request.opened` of the project, ignores another project, no read after abort
- [x] 4.3 `schemas/board-action.schema.ts` (Valibot `{ projectId, changeId }`)
- [x] 4.4 Bind `BoardToken` as a singleton in the composition root (`apps/web/src/lib/server/composition/tokens.ts`, `wire.ts`), with the optional `decorateBoardService` seam
- [x] 4.5 `server/board-actions.ts` `runBoardAction`: id parsing, project ownership (404), lifecycle refusal (409); unit tests
- [x] 4.6 `remote/board.remote.ts`: `getBoard` (404 on unknown project), `watchBoard` (app scope, abort read before first await), `startChange` and `pauseChange` (call `runBoardAction`, `error(status, message)` on failure, `void getBoard(projectId).refresh()`, `await requested(watchBoard, LIVE_LIMIT).reconnectAll()`)

## 5. Board UI

Blocked by: 4

- [x] 5.1 `hooks/use-board.svelte.ts`: `getBoard` + `watchBoard`, refresh when stale (like `use-specs.svelte.ts`), one 60 s clock tick, `start`/`pause` with `.updates(getBoard(id).withOverride(markPending(...)), watchBoard(id))` and per-row error message
- [x] 5.2 Components `BoardList`, `BoardGroup` (`<details>`), `BoardRow` (link, waiting dot with label, references, status line, time, actions outside the link), `StatusLine`; component tests where logic exists
- [x] 5.3 Replace `routes/projects/[project]/+page.svelte` and `shapings/+page.svelte` with the board views; add placeholder routes `changes/[change]/+page.svelte` and `shapings/[shaping]/+page.svelte`
- [x] 5.4 `features/board/index.ts` exports; `bun run typecheck` and `bun run lint` clean

## 6. Dev fixture and seeds

Blocked by: 4

- [x] 6.1 Fixture `MainSessions` (in-memory), settable `StatusSignalSource`, `ShapingSignals` and `GateStatus`, and a counting `decorateBoardService`, bound only with `LIVESPEC_DEV_FIXTURE=1` through `devFixtureAdapters` and new `UiAdapters` keys passed by `compose.ts` to the existing `AppAdapters`/`ShapingAdapters` seams
- [x] 6.2 `server/board-seed.ts`: named `scenario` variants (`flow-order`, `phases-only`, `closed`, `ordering`, `reasons`, `actions`, `shapings`, `count`, `missing-pack`), each on its own repository, through the real services with idempotency keys and fixture gate approvals; unit tests per variant over in-memory deps
- [x] 6.3 `resetFixture` also deletes changes, Shapings, their child rows and their outbox effects (dev-only store delete), and clears fixture signals and gate approvals; test that seeding `shapings` after a reset still yields an `investigating` Shaping
- [x] 6.4 `fixture.remote.ts` commands `seedBoard`, `setBoardSignal`, `addBoardChange` and `boardCalls` (`setBoardSignal` publishes a project `request.opened`); `tests/journeys/support/seed.ts` and `tests/e2e/support/fixture.ts` helpers; add `seedBoard` to `SEED_ALLOWED` in `tests/repo/journeys-check.ts`

## 7. Playwright technical checks

Blocked by: 5, 6

- [x] 7.1 `tests/e2e/board-request-count.e2e.ts`: Changes and Shapings views make equal remote requests for 1 and 20 rows
- [x] 7.2 `tests/e2e/board-live.e2e.ts`: a signal and a created change from the fixture update an open board without reload; another project's event does not refetch; after disconnect a signal causes no `version` read (`boardCalls`); Pause is single-flight (no separate `getBoard` request)
- [x] 7.3 `tests/e2e/board-actions.e2e.ts`: refused Start (`pack-not-installed`) shows the message and keeps the row; Start for another project's change fails with 404; time advances 59m → 1h with `page.clock` and no remote request

## 8. User journeys

Blocked by: 5, 6

- [ ] 8.1 Journeys in `tests/journeys/board-changes.journey.ts`, one per user scenario, titled `<Requirement> / <Scenario>`, actions through `agent.act`, checks through `expect`, seeds through `seed.ts`: Groups in flow order; A change without a spec delta stays in its phase group; Empty groups are hidden; Closed is folded; Shipped and abandoned are told apart; Row shows every reason; Row opens the change page; Waiting rows come first; User starts a ready change; Blocked change offers no Start; User pauses a running change; A waiting change can be paused
- [ ] 8.2 Journeys in `tests/journeys/board-shapings.journey.ts`: Shapings grouped by status; Shaping row
- [ ] 8.3 Record with `bun run test:journeys --workers 1`, commit `.e2e/cache/` entries; `bun run test:journeys:replay` passes
- [ ] 8.4 Add the scenario ↔ journey matrix to `apply.md`, and run the full gate `bun run check`
