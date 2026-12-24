## Context

`brainstorm.md` holds the intent, scope and product decisions. This document covers how they are built.

Current state that shapes the design:

- `apps/web` features follow `route → component → hook → remote → server`. Dialog kinds register a `DialogKind` and a `DialogItemSource`. One `watchItems` stream carries a version per open dialog.
- `changes.timeline(id)`, `shapings.timeline(id)`, `units.listUnits(changeId)`, `reviews.listFindings(changeId)`, `requests.listByItem(...)` and `pool.listSessions(...)` each answer in a fixed number of queries.
- The session pool runs all work of one session on a serial chain. ACP updates pass `acp/v1/decode.ts` → `ToolTitles` → `UpdateHub` → `activity-log.ts`.

Two pool facts were confirmed with a throwaway test on the pool testbed (2026-12-23):

- A `signal` queued before an interrupt is delivered right after it, and the session is `running` again.
- An Input stored through `InputQueue.enqueue` alone is never delivered, whether the session is idle or running. Only `SessionPool.enqueue`, a launch, a turn end or a restart schedules a delivery. The orchestrator's `forward`, the scouts' results and the reviews' hand-offs all use the queue alone.

## Goals / Non-Goals

**Goals:**

- One read model per dialog, built by pure functions from the module reads, with a fixed number of reads.
- No new live stream per dialog.
- Pool changes that stay additive for every other caller.

**Non-Goals:**

- Recording new unit, review or brief data. The dialogs show what the modules store.
- Request, unit and review dialogs.
- A generic redaction of secrets an agent reads from files.

## Decisions

### D1. The dialog stack's stream carries the live token

`DialogKind` gains `live?: true` and `DialogItemSource` gains an optional `version(id)`.

- `stackVersions` calls `version(id)` when the source has one, else `load(id)` as today. Every signal re-reads all refs of the stream, so a session's activity must not reload the change dialog below it.
- For a live kind the frame never shows the banner. When the live version differs from the loaded one it reloads the item, one reload at a time and at most one successful reload per live value, so an item newer than a lagging stream does not reload in a loop. A failed reload is tried again up to 3 times (after 1, 2 and 4 seconds): the failed value may be the item's last one, and a live dialog has no Reload button. A version of `null` reloads into the "Not found" dialog.
- While one of the page's own commands runs, its response brings the new data, so live reloads wait and compare versions afterwards, for at most 10 s: a command that hangs longer keeps running, but no longer holds the reloads back. The chat's `createMutationCover` moves to `lib/shared/domain` for this.
- `MainPanelProps` gains `latest`, the live version, which the panel's hooks follow to refresh their own queries.

*Alternative:* one `query.live` per panel, as the issue text says. Rejected: six HTTP/1.1 connections per host, four already held (approved in the brainstorm).

### D2. Live tokens are in-memory counters

`createTimelineStamps(bus, epoch)` follows `createBoardStamps`: `<epoch>.<count>`, bumped by events, created before any stream subscribes.

| Counter | Bumped by |
|---|---|
| `change:<id>` | `units.changed`, `reviews.changed`, `doc.delta-changed`, `session.state-changed` with that `changeId`; every `change.*`, `request.*`, `scouts.changed` and `project.settings-changed` of the project |
| `shaping:<id>` | `session.state-changed` with that `shapingId`; every `shaping.*` (a Shaping can show another one as a chip), `change.*`, `request.*`, `scouts.changed` and `chat.message-posted` of the project |
| `session:<id>` | `session.activity` bumps a counter of its own, which only the newest activity page follows; the rest of the dialog follows `session.state-changed`, `input.queued`, `input.state-changed` with that `sessionId`; every `change.*`, `request.*`, `shaping.*`, `units.changed`, `reviews.changed`, `scouts.changed` and `project.settings-changed` of the project (its label, and the status of the change or Shaping it works for) |

A change's status and its `Dependencies` depend on other changes and on `dependencyBlock`, and `request.answered` and `chat.message-posted` carry no subject, so those events bump the whole project. The cost is one extra read of an open dialog. `shapings.recordProgress` gains the event it did not publish: a long investigation shows nothing else.

`watch(ref, onChange)` subscribes at once, because an event between a lookup and the subscription would be lost. It does not know the project yet, so a project-wide event of another project may cause a version read; the version is unchanged and nothing is sent.

The Cost group keeps its own read. Usage is stored just after the turn's end, so following the token would show the previous total anyway.

### D3. New event `session.state-changed`

Payload: `{ sessionId, state, changeId?, shapingId? }`, with `state` one of the seven pool states. The pool publishes it when it stores a session and after every stored state change, and with an unchanged state when a wait after an interrupt ends and when the effort changes, because the dialog shows both. No existing event tells that a turn started or ended, and the Interrupt button depends on exactly that. `moveTo`, `resumeOne`, `openSession` and `reopen` are the only writers of the state; `endWait`, `undoWait` and `sendEffort` publish the unchanged one.

It is published inside the session's chain, so a handler MUST NOT wait for that chain. The stamps only count.

### D4. Tool call detail

- **Contract:** the `tool-call` update gains optional `diffs: readonly FileDiff[]` and `output: string`, set only on `completed` and `failed`.
- **Decode:** `agentUpdateOf` also returns the content blocks. `ToolTitles` becomes `ToolCalls` and remembers, per call, the last non-empty diffs and the last non-empty output. ACP says that content replaces earlier content, but some agents send the diff with the first update and an empty list with the last one.
- **Failed calls** report no diffs, because the edit was not applied.
- **Bounds** (pure function `toolDetail` in the pool's domain): 20 diffs per call, 8 KiB per diff side (head kept), 8 KiB of output (tail kept, as `OUTPUT_TAIL_BYTES`). Every cut sets a flag that the UI shows. Paths inside the session's cwd are stored relative to it.
- **Secrets:** redacted before cutting, in the text, diffs and output of every activity row; a merged message row is redacted as a whole, because a secret can span two chunks. The known secrets are the session's MCP environment values, header values (whole, and without a `Bearer ` prefix), its token, kept in the in-memory `LiveSession`, and the app's known secrets (`AppAdapters.knownSecrets`), read again for every row because a forge token becomes known only when it is first used. Values shorter than 8 characters are left alone, because replacing `true` or `1` would make the output unreadable.
- **Storage:** nullable JSON columns `session_activity.summary` (paths, line counts, sizes, cut flags) and `detail` (the content). Pages select the summary only; `activityDetail(id, seq)` reads one row's content when the user unfolds it. Older rows read back without both.

### D5. Waiting after an interrupt

Nullable column `sessions.hold_after`: the highest position among the session's `queued` and `delivered` Inputs at the interrupt, or 0. `delivered` counts too, because a restart puts unread Inputs back to `queued`.

- `interruptSession` stays outside the session's chain. A delivery holds the chain while it awaits a steering answer, and a hung agent would otherwise block the button. It does not trust the stored state, which can lag behind the agent. For a live session it stores the hold, asks the port whether a turn runs, and cancels; every step on the chain reads the stored row, so the `turn-ended` handling sees the hold. No running turn or a failed cancel restores the previous value, which may be an earlier wait, unless the hold changed meanwhile, and schedules a delivery, because one may have been skipped meanwhile.
- Interrupts of one session run one after the other, on a chain of their own that ends once the cancel is sent. The subagents are stopped after that, all at once and in the background: the interrupt answers when the cancel is sent, so a hung subagent neither blocks the button nor the `Interrupted` row (owner decision 2026-12-23).
- A wake hands over one Input and then schedules the next delivery, so the stored state reads `running` before anything is steered. Otherwise a hung steering request would leave it `idle`, and the dialog would not offer `Interrupt`.
- `InputDelivery.deliver` gains `proceed?: (input) => Promise<boolean>`, asked before each Input. The pool answers no once a hold is stored, and for an Input it has not checked for a milestone yet, because the delivery lists the queue again.
- `SessionTurns` remembers the interrupt: the turn ends `interrupted` when its prompt returns, whatever the stop reason, and an Input whose steering is answered later with "not taken" goes to the inbox instead of starting a turn. One the agent took is never sent again. The next delivered Input takes the inbox along, as today.
- `heldInputs(rec, queued)` is pure: held while no queued `instruction` or `answer` has a position above `hold_after`.
- `scheduleDelivery` and `serveWake` check it. While the interrupted turn is still ending, nothing is delivered. Once released, the hold is cleared and the queued Inputs go out in position order through the existing path.
- A successor session starts without a hold. `SessionView.held` lets the dialog say why the session is idle.

*Alternative:* skip the delivery when the turn end reason is `interrupted`. Rejected: any later `signal` would wake the session, and a restart would forget it.

### D6. The pool delivers what the queue stores

The pool subscribes to `input.queued` and calls `scheduleDelivery` without awaiting it. This fixes every producer at once, and later producers cannot get it wrong.

`SessionPool.enqueue` must store the trigger before any delivery can see the Input, or a milestone would be sent without its effort decision. `InputQueue.enqueue` therefore takes a write that runs in its own transaction, and the pool stores the trigger with it. This stays outside the session's chain: a chain blocked by a hung agent must not delay storing the user's answer.

*Alternative:* route the producers through `SessionPool.enqueue`. Rejected: three modules would depend on the pool, and the orchestrator would close a composition cycle.

### D7. Read model

`TimelineService` (`features/timelines/server`) reads once per module and calls pure functions:

- `changeRows(input)` turns `TimelineStep`s into rows in `seq` order. `phase-entered` and `phase-returned` become phase rows, every other kind an event row.
- A phase row's outcome comes from the next phase step or the close: `current`, `done`, `returned` or `stopped`.
- Reviews and requests nest under the phase row with the same phase id and iteration. A request without an origin nests under the current phase row, else under the last row.
- `unitLines(units, reviews, window)` attaches receipts to the phase row whose time window holds them, and unit reviews by their phase and iteration. Step names: first start `implement`, start after a red finish `retry`, after a green one `fix`; the first round of a persona `review`, its later rounds `re-review`.
- The current build row also lists units without steps, with their status. Earlier build rows list only units with steps.
- `expectedPhases(flow, position)` gives the phases after the current one, from `packs.flows([pin.versionId])`.
- `sessionLabel` builds a session's label from its role and a unit name (found through `Receipt.sessionId`, `Round.reviewerSession` and `FixLoopService.attempts`, one more fixed read, because a unit the fix loop is building has no receipt that names its session) or a scout's task (`scouts.listBySubject`). A restart can replace a session by a successor with a new id and the same `taskId`, so surveys, review rounds and attempts are matched by `taskId`, and a step or review row opens the latest session of the task; the session dialog of a change reads the change's sessions once for this. `taskId` is internal and never shown.
- `shapingRows` maps every Shaping step to a row. A Shaping has no fixed flow, so it has no expected rows.

Row keys are stable (`s<seq>`, `u~<unitId>~<receipt seq>`, `v~<reviewId>`, `q~<requestId>`), so expanded rows survive a refresh.

### D8. Row details through `getItem`

An expanded row loads `getItem({ kind: "timeline-step", id: "<change|shaping>~<subject id>~<row key>" })`. The kind has an item source and no dialog. The body is `{ brief, report, documents }`, each a list of typed blocks (`text`, `output`, `list`, `references`, `replaced`), so one component renders every row.

- A phase row's brief is the phase entry Input (`change:<id>:phase:<phase id>:<iteration>`), found among the Inputs of the change's main sessions.
- Only the current spec delta, plan and Shaping brief are stored. They show on the latest row that produced them. Earlier rows say "Replaced by a later iteration" instead of showing content that did not exist then.
- An open detail reloads on a new live token only while its row is not final.

### D9. Activity pages

`SessionPool.latestActivity(id, { before?, limit })` returns the newest rows below `before`, ascending. The dialog loads 50 rows and older pages on request. On a new token only the newest page is read. `mergeActivity` (pure) joins it by `seq` with what is loaded. The pages must overlap, not just touch, because the last message row still grows in place. Without an overlap the loaded rows are dropped, so the user never sees a silent gap.

### D10. Actions

- The commands `runTimelineAction` (actions `pause`, `resume`, `interrupt` and `new-session`) and `stopSession` take ids only and act as `user`. An unknown item is 404, a refusal 409 with the service's message.
- Each command sets `getTimeline(ref)`, refreshes `getItem` of the affected dialog and reconnects the stack's streams named by the client. `features/dialogs` exports `activeWatches()` for that.
- A new session of a change calls `replaceMainSession`, or `ensureMainSession` when none is stored. Of a Shaping it calls `ensure(id, { retry: true })`, which now returns `opened`, `live` or `none`; the last two are refusals.
- `interrupt` first checks that the main session runs a turn. A turn that ends between the check and the call still records an `Interrupted` row; the user did press the button.
- `stopSession` refuses the roles `main` and `shaping`.
- Buttons come from the pure functions `changeActions` and `shapingActions`, and the server decides again on the call.

### D11. Related panels

The change, Shaping and session kinds bring their own `Related` component over groups in the item body. A row opens a dialog when its kind is registered and is plain text otherwise. Issues use `ReferenceChip`. A living spec item is a button with its kind and title that opens its dialog, because the reference index holds no durable docs yet (#233) and a chip would say "not found"; an item the delta adds is plain text with its kind and title. Both show the operation of the delta in place of a state. Every stored prose text goes through `RichText`; inside a button only the chip's label is shown. The change panel ends with `CostGroup`. `dialogOf` maps `session` and `shaping` references to the new dialogs, so the Shaping label in the chat opens its dialog too.

### D12. Entry points

- A board row keeps a real link (`?d=change:<id>` on the board of its kind). A plain click opens through the dialog stack, so Back and `Esc` behave like any dialog.
- The old routes call the query `itemPage({ projectId, kind, id })`, which answers with a redirect to that link.
- `formatSince` and `phaseLabel` move from `features/board/domain` to `lib/shared/domain`, because two features use them.

### D13. Tests and fixture

- UI logic is tested as pure functions; rendered behaviour in the e2e Army technical checks and journeys (Playwright until `main` dropped it, #374). The repository has no component harness.
- `seedTimeline(scenario)` creates changes and Shapings through their services, and units, receipts, review rounds and sessions through their repositories, because the services would run git and Verify.
- The dev server binds a scripted agent port. The fixture's main sessions open real pool sessions while a timeline scenario is seeded, and fake ids otherwise, as today. The seed stores them `idle` with an agent, then calls `SessionPool.recover` once (a second seed without a reset is refused, because `recover` would resume sessions that are already open; so is a seed over live sessions of another agent), so Interrupt, Stop and delivery run the real pool. The seeded agent has no enabled model, so a new session stays `pending`.
- `recover` handles every stored open session, so `resetFixture` closes the pool's sessions and deletes their rows and Inputs first.
- `driveSession` (technical checks only) emits agent updates.

## Risks / Trade-offs

- [`input.queued` now wakes sessions that used to stay idle] → This is the specified behaviour of `inputs`. Contract tests cover idle, running, held and pending sessions. The slot rules still apply.
- [Stopping a subagent whose steering request hangs waits for that agent] → As today. The main session's cancel is already sent by then. Follow-up: #305.
- [An application `instruction` also releases the wait] → Phase entries and review hand-offs come from the user's answers. Accepted; a stricter rule needs an origin on Inputs.
- [Activity rows grow by up to about 330 KiB per call] → Only edits reach that size, and pages do not carry it. Activity has no retention today; retention is a follow-up: #349.
- [Secrets printed from files are stored in the local database] → Same exposure as the agent's own history. Known secrets are removed.
- [A busy session refreshes its dialog up to four times a second] → An activity event reads the session row twice and the newest activity page once, coalesced to one in flight.
- [Unit and review rows stay empty in production until #40 and #43] → Seeded journeys prove the rendering.

## Migration Plan

One forward migration in the `sessions` module, `202701040002_sessions_detail_and_hold`, adds the three nullable columns. Its name must sort after every migration already shipped (the newest is `202701040001_fixloop_create_tables`): all modules share one ordered list, and an earlier name would stop existing installs from starting. Existing rows need no backfill. Rollback: revert the PR; the extra columns are ignored by the older code.

## Open Questions

None.
