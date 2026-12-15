## Context

- The `Shapings` and `Changes` routes under `apps/web/src/routes/projects/[project]/` render `ViewPlaceholder`. The project layout (`+layout.svelte`) already resolves the project through `useProject`, and `ProjectNav` already links both views.
- `@livespec/changes` exposes `listChanges(projectId)`, which returns `ChangeRow` (status, every reason, stage, pin, phase, times) with a fixed query count, and `boardVersion(projectId)`. `@livespec/shapings` exposes `listShapings(projectId)`, which returns `ShapingRow` (status, sources, counts, times), and `shapingsVersion(projectId)`. Both services are bound in the composition root (`ChangesToken`, `ShapingsToken`).
- The board version moves only with timeline rows. Status reasons from `StatusSignalSource` (open requests, workers, CI) and `ShapingSignals` move without a row.
- Live patterns already in the app: `liveValue` + `watchEvents` (`src/lib/server/live/`), used by `watchSpecs` and `waitingForYou`. Request-count Playwright tests exist for the specs, settings and usage pages (`tests/e2e/*-request-count.e2e.ts`). Journeys seed through `tests/journeys/support/seed.ts`, which calls the dev fixture `fixture.remote.ts`.
- Start in production opens a main session through the session pool (`poolMainSessionsOf`), which spawns an ACP agent. The dev fixture does not override `mainSessions` today.

## Goals / Non-Goals

**Goals:**
- Two grouped, live lists with the row layout, ordering and actions approved in `brainstorm.md`.
- One read and one live stream per project screen, independent of the row count.
- Start and Pause from the row, with optimistic feedback and single-flight refresh.
- One journey per user scenario, plus Playwright checks for live updates and request counts.

**Non-Goals:**
- The change page and the Shaping page. `ui-timelines` builds them; this change only adds placeholder routes so that row links resolve.
- Resume, abandon, priority and dependency editing, "Init specs", and opening a Shaping.
- A Fixes group, or any notion of a change kind.
- Chat widgets and notifications.
- The header's waiting-for-you count (`ui-shell-dialogs` › "Waiting-for-you badge", fed by `AttentionSource`) is unchanged. On the board, rows of both lists get the waiting dot.
- The `ui-shell-dialogs` requirement "Project navigation" is unchanged: its placeholder clause already ends when a view's own change fills it, which this change does for `Shapings` and `Changes`.

## Decisions

**D1. Feature folder `src/lib/features/board/`.** It follows the existing feature layout (`domain/`, `server/`, `schemas/`, `remote/`, `hooks/`, `components/`, `index.ts`).
- **Pure domain:** `domain/` holds pure functions over plain row data: grouping, ordering, the outcome label, the status line text and the relative time. It is unit-tested with `bun test`.
- **Server service:** `server/board.service.ts` assembles the board from narrow ports.
- **Remote file:** `remote/board.remote.ts` stays a thin adapter.
- Alternative rejected: putting grouping in the components. That would make the ordering rules testable only through the browser.

**D2. Grouping happens on the server; the client renders.** `getBoard` returns `{ version, changes: Group[], shapings: Group[] }`, already grouped and ordered, with each row carrying display-ready fields (status, reasons, issues, `updatedAt`, outcome, `actions`).
- Grouping uses phase kinds, so `Not started` → `specify`…`ship` → `Closed` are fixed keys. The label of a phase group is the phase id of its rows' pin, and the bundled pack uses the kind names (define → `Define`).
- Two packs could give one kind different ids. In that case rows of the same kind share one group, labelled by the kind: the group is keyed by kind, and the label is the kind's display name, so `specify` shows as `Define`.
- `actions` (`start`, `pause`) is derived on the server from status and stage, so the UI holds no lifecycle rule.
- Alternative rejected: grouping on the client. That would duplicate the rules and change the payload shape whenever a group rule changes.

**D3. Live token.** Rejected: only `boardVersion`, which misses signal-driven reasons; and streaming the rows, which the platform rules forbid. The design:
- `watchBoard(projectId)` is a `query.live` over `liveValue`. Its token is the project's event stamp as a string (internal deviation: it replaces `"<boardVersion>.<shapingsVersion>#<tick>"`, because a per-stream tick cannot be compared with what `getBoard` read). `BoardStamps` (`createBoardStamps(bus, epoch)`, stamp `<epoch>.<count>` with a per-process epoch, `BoardStampsToken`, a singleton disposed with the scope) subscribes once to every board event (`change.*`, `shaping.*`, `request.*`, `session.created`, `session.ended`, `pull-request.checks-changed`, `verify.finished`, `unit.attempt-finished`) and counts them per project.
- The stream yields only when the stamp changed (default equality). The singleton is created before any stream subscribes, so bus delivery order makes a stream re-read see the bumped stamp.
- `getBoard` returns `version`, the stamp read before any list. The hook refreshes when `isStale(board.version, token)`, i.e. `token !== board.version`. While a command runs, the hook only remembers the latest token; when the last command settles (success or failure) it checks that token once, so a single-flight read at the same stamp causes no extra read and a moved stamp does.
- Session and request events are matched on `event.projectId`, which every `EventOf` carries.

**D4. Last update time of a change.** `ChangeRepository` gains `lastStepAt(projectId): Promise<ReadonlyMap<ChangeId, Date>>`, one `max(at) group by change_id` query, and `listChanges` sets `updatedAt` from it (fallback `createdAt`).
- The read is covered by the repository contract suite, so the SQLite repository and the in-memory fake agree.
- No schema migration: `change_step` already has `at`.
- Alternative rejected: storing `updatedAt` on the change row. That needs a migration and a write in every command.

**D5. Issues of a change.** `ShapingsService` gains `changeIssues(projectId): Promise<ReadonlyMap<ChangeId, readonly number[]>>`, read with one query over the approved Shapings of the project.
- A pure domain function, `issuesByChange(entries: { brief, outcome }[])`, maps `brief.changes[i].covers` through `outcome.created` (matched by `index`) and `brief.amendments[].covers` through `amended` (matched by `changeId`).
- Numbers are de-duplicated and sorted ascending.
- A change outside any Shaping is absent from the map.
- The repository gains `approvedBriefs(projectId)`, which returns id, brief and outcome of approved Shapings.
- The data lives where it is owned, so the board needs no copy.
- Alternative rejected: storing issues on the change. That would duplicate the brief and needs a `change-lifecycle` migration.

**D6. Board service ports.** `createBoardService(deps)` takes `Pick<ChangesService, "listChanges">`, `Pick<ShapingsService, "listShapings" | "changeIssues">` and `stamps: Pick<BoardStamps, "stamp">` (internal deviation: the stamp replaces the two package versions). It needs no clock: times are sent as ISO strings, and the client formats them.
- `read(projectId)` calls each list read once and `changeIssues` once, in parallel.
- Tests use the in-memory change repository fake of `@livespec/changes/fakes` behind the real `createChangesService`, and the Shapings in-memory fakes. Anything owned by another change stays behind these ports (domain-contracts rule).
- The service is bound as a `singleton` (`BoardToken`) in `wire.ts`, like `SpecsServiceToken`. `getBoard` and the commands resolve it from `locals.scope`, and `watchBoard` from `appScope()`; a request-scoped binding would throw there.
- `server/board-actions.ts` `runBoardAction(deps, raw, action)` holds the action rules: parse both ids, check that the change belongs to the project, call `start` or `pause` with actor `user`, and map refusals to `{ status, message }` (404 for a bad id, an unknown project or a foreign change; 409 for a lifecycle refusal). It is unit-tested, so the remote file only calls it, raises `error()`, refreshes and reconnects.

**D7. Remote functions** in `board.remote.ts`:
- **Validation:** every argument uses a Valibot schema; `projectIdSchema` comes from `shell`, and `boardActionSchema = { projectId, changeId }` lives in `schemas/`.
- **`getBoard`:** `query(projectIdSchema)`. It returns a 404 on an unknown or malformed project, using the same guard as `specsProjectId`.
- **`watchBoard`:** `query.live(projectIdSchema)`. It resolves app-scope services and reads the abort signal before the first await.
- **`startChange` and `pauseChange`:**
  - Each is a `command(boardActionSchema)`.
  - It calls `runBoardAction` (D6) and turns a failure into `error(status, message)`; on success it calls `void getBoard(projectId).refresh()`.
  - The client calls `.updates(getBoard(id).withOverride(markPending(changeId, action)))`. `markPending` is a pure domain function that sets the row's status line to "Starting…" or "Pausing…" and removes its action.
  - Each command also calls `requested(watchBoard, LIVE_LIMIT).reconnectAll()`, and the client passes `watchBoard(projectId)` in `.updates(...)`. This follows the living rule of `ui-shell-dialogs` › "Live data over SSE", so the stream restarts on the new versions after a mutation.

**D8. Routes and components.**
- **Routes:** `+page.svelte` (Changes) and `shapings/+page.svelte` render `BoardList` through `useBoard(id)`. The two views are filtered from the same `getBoard` result, deduped per instance.
- **Components:**
  - `BoardGroup` uses a native `<details>`/`<summary>`: open by default, closed for `Closed`, `Approved` and `Declined`.
  - `BoardRow` renders the row as a link: `<a>` to `/projects/<id>/changes/<changeId>` or `/projects/<id>/shapings/<shapingId>`, with action buttons outside the link.
  - `StatusLine` renders the reasons.
- **Waiting dot:** it has an accessible label "Waiting for you".
- **Placeholder routes:** `changes/[change]/+page.svelte` and `shapings/[shaping]/+page.svelte` show `ViewPlaceholder` until `ui-timelines` replaces them.
- **Empty board:** an empty list shows "No changes yet." or "No Shapings yet.".

**D9. Relative time.** `formatSince(updatedAt, now)` is a pure function that returns `just now`, `5m`, `3h` or `2d`.
- `now` comes from a client clock tick: one `$state` timestamp updated every 60 s by a single interval in the hook. No request is made, and the tick is disposed with the component.

**D10. Dev fixture for tests and journeys.** It lives under `apps/web/src/lib/features/dev-fixture/`, is active only with `LIVESPEC_DEV_FIXTURE=1` like the other fakes, and none of it is in the binary.
- **`seedBoard({ scenario })`:** named variants, each on its own `acme/board-<scenario>` repository, create exactly the rows one group of scenarios needs, through the real services and with idempotency keys. Variants: `flow-order`, `phases-only`, `closed`, `ordering`, `reasons`, `actions`, `shapings`, `count` (with `count: n`), `missing-pack`. Task 6 of the plan lists the rows of each.
- **Fixture gates:** a settable `GateStatus` passed through `UiAdapters.gateStatus` to the existing `AppAdapters.gateStatus`. It approves gates only for changes the seed marks and defers to the requests service's gates otherwise. This lets the seed move changes to `build`, `ship` and merged on the bundled pack (plan gate `always`, ship gate `human`).
- **Reset:** `resetFixture` clears the fixture signals and gate approvals, and also deletes (dev-only, through the store) the changes, Shapings and their rows of removed projects. Without it, earlier Shapings keep counting against the app-wide `shapingSessions` limit, and new ones would open as `queued`.
- **Board decorator:** `UiAdapters.decorateBoardService` (like `decorateUsageReports`) counts `read` and `version` calls for the Playwright checks.
- **Fixture main sessions:** an in-memory `MainSessions`, so Start never spawns an agent.
- **Settable signals:** a `StatusSignalSource` and a `ShapingSignals` whose project maps the tests set. Setting one publishes a `request.opened` event for the project with a fixture request id. Listeners only re-read, so the live token moves through the same path as in production.
- **Refused Start:** `boardSeed` can add a ready change to a project whose workflow pack is not installed (the fixture writes the project's `workflowPack` setting directly in the store to a pack id with no installed version, so `resolvePin` fails), so Start is refused with `pack-not-installed`. The refusal is checked with Playwright, not as a journey.
- **Clock for the time format:** the services stamp rows with the system clock, so the seed cannot backdate them. The 59m → 1h boundary is checked as a unit test with an injected `now`. In Playwright, the test reads the row's `updatedAt` through `getBoard`, then `page.clock.install({ time: updatedAt + 59 min })` before opening the page, and advances by 60 s.
- **Seed helpers:** `tests/journeys/support/seed.ts` gains `seedBoard` only. `tests/e2e/support/fixture.ts` gains `seedBoard`, `setBoardSignal`, `addBoardChange` and `boardCalls`.
- **Reset of in-memory fixture state:** `resetFixture` also clears the fixture signals and gate approvals.

**D11. Request budget.** `tests/e2e/board-request-count.e2e.ts` measures remote requests until quiet for boards of 1 and 20 changes (and Shapings) and asserts equal counts, as `specs-request-count.e2e.ts` does. `tests/e2e/board-live.e2e.ts` checks that a fixture signal and a fixture Start from another context update an open board without reload and without polling.

## Risks / Trade-offs

- [The stamp token can refresh the board for events that changed nothing visible] → The refresh is one `getBoard` call, and spurious refreshes are bounded by the project's event rate. This is acceptable compared with stale rows. The stamp is `<epoch>.<count>`, with one random epoch per process, so a restart (counter back at 0) never collides with a stamp a client still holds.
- [Phase groups keyed by kind hide differing phase ids across packs] → Packs in v1 have one phase per kind in practice. If a pack ever has two phases of one kind, grouping by phase id becomes a follow-up: tracked in #201.
- [`changeIssues` parses every approved brief per read] → One query per read. The number of approved Shapings per project is small. Revisit with a stored projection if it grows: tracked in #200.
- [Start in dev needs a fake main session] → It is bound only with the dev fixture flag. Production keeps the session pool.
- [Placeholder routes for the change and Shaping pages may conflict with `ui-timelines`] → They are single-file placeholders that `ui-timelines` replaces in place. The paths follow the design's navigation. Noted on #56.

- [Fixed test ports (4399 Playwright, 4410 journeys) block parallel worktrees] → Test infrastructure, not this change: tracked in #199.
- [The compose-heavy `seedBoard` fixture test adds to the CI-load timeout risk of `fixture-modes.test.ts`] → Same cause as #198; noted there.

## Migration Plan

No data migration. `updatedAt` is derived from existing `change_step.at`, and `changeIssues` from existing brief and outcome columns. Rollback is reverting the change.

## Open Questions

None.
