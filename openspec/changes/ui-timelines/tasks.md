## 1. Contracts and events (`domain-contracts`, `shaping`)

Blocked by: none

- [x] 1.1 Add `FileDiff` and the optional `diffs` and `output` of the `tool-call` update; contract test on the scripted agent
- [x] 1.2 Add event `session.state-changed` and the `progress` step of `shaping.step-recorded` to the catalog; place the new event in the exhaustive switches of `@livespec/orchestrator` and `@livespec/usage`
- [x] 1.3 `recordProgress` publishes `shaping.step-recorded` with step `progress`

## 2. Module reads (`requests`, `orchestrator`, `inputs`)

Blocked by: none

- [x] 2.1 `RequestRow` carries `origin` and `answer`
- [x] 2.2 `listMessages` takes a `thread`, in the service, the SQLite and the in-memory chat store
- [x] 2.3 `InputDelivery.deliver` asks an optional `proceed` check before each Input; `InputQueue.enqueue` runs a caller's write in its transaction

## 3. Session pool: tool call detail (`session-pool`)

Blocked by: 1

- [x] 3.1 ACP decode and `ToolCalls` keep diffs and output per call; failed calls report no diff; steering and stop reasons unchanged
- [x] 3.2 Pure `toolDetail`, `toolSummary`, `lineDiff` and `redactSecrets` with their bounds
- [x] 3.3 Session secrets collected at launch and resume; every activity row redacted before it is stored; the app's known secrets wired into the pool
- [x] 3.4 Migration `202701030001_sessions_detail_and_hold`; repository stores summary and detail; reads `latestActivity` and `activityDetail`

## 4. Session pool: interrupt and delivery (`session-pool`)

Blocked by: 1, 2, 3

- [x] 4.1 `session.state-changed` published by every state write
- [x] 4.2 `SessionTurns` ends an interrupted turn whatever the stop reason and never restarts from a late steering answer
- [x] 4.3 `hold_after`: interrupt outside the chain, by the agent session's own state, `heldInputs`, checks in delivery, wake and recovery
- [x] 4.4 The pool subscribes to `input.queued`; `enqueue` stores Input and trigger in one transaction

## 5. Session pool: session reads and ensure result (`session-pool`)

Blocked by: 4

- [x] 5.1 `SessionPool.session(id)` and the wider `SessionView`
- [x] 5.2 `ShapingSessions.ensure` reports what it did

## 6. Dialog shell: live kinds (`ui-shell-dialogs`)

Blocked by: none

- [x] 6.1 `DialogItemSource.version` used by `stackVersions`
- [x] 6.2 `DialogKind.live`, `MainPanelProps.latest`, self-reloading `useDialogItem` that waits for the page's own commands, no banner for live kinds
- [x] 6.3 `RelatedRow` is plain text when its kind has no dialog; export `activeWatches`
- [x] 6.4 Fixture kind `fixture-live` for the technical checks

## 7. Timeline domain (`ui-timelines`)

Blocked by: 2, 3, 5

- [x] 7.1 Move `formatSince` and `phaseLabel` to `lib/shared/domain`
- [x] 7.2 `changeRows`, `phaseOutcome`, `unitLines`, `expectedPhases`, `shapingRows`
- [x] 7.3 `rowDetail` for every row type, with the replaced-document rule
- [x] 7.4 `sessionLabel`, related groups, `changeActions`, `shapingActions`, `mergeActivity`

## 8. Timeline service and wiring (`ui-timelines`, `composition-root`)

Blocked by: 6, 7

- [x] 8.1 `createTimelineStamps` over the events of design D2
- [x] 8.2 `TimelineService`: items, timelines, details, activity, Inputs, thread, with a fixed number of module reads
- [x] 8.3 `TimelineActions`: pause, resume, interrupt, new session, stop, with their refusals
- [x] 8.4 Item sources `change`, `shaping`, `session`, `timeline-step`
- [x] 8.5 Composition: tokens, `bindTimelines`, `startTimelines`, `agentSessions` and `decorateTimelineService` seams

## 9. Remote functions and hooks (`ui-timelines`)

Blocked by: 8

- [x] 9.1 Schemas and `timelines.remote.ts` (queries and commands with their refreshes)
- [x] 9.2 Hooks: timeline, row detail, activity, activity detail, Inputs, thread, actions, item page

## 10. Change and Shaping dialogs (`ui-timelines`)

Blocked by: 9

- [x] 10.1 Shared parts: timeline, rows, unit lines, row detail, action bar, related panel
- [x] 10.2 `ChangeMain` with the Cost group; kind `change`
- [x] 10.3 `ShapingMain` with findings, thread and outcome; kind `shaping`

## 11. Session dialog and entry points (`ui-timelines`, `ui-board`)

Blocked by: 10

- [x] 11.1 `SessionMain` with activity, tool detail and Inputs; kind `session`
- [x] 11.2 `session` references open the session dialog
- [x] 11.3 Board rows open dialogs; the old routes redirect through `itemPage`

## 12. Dev fixture (`user-journeys`)

Blocked by: 8

- [x] 12.1 Scripted agent port and pool-backed main sessions for seeded timelines
- [x] 12.2 `seedTimeline` scenarios
- [x] 12.3 `resetFixture` closes and clears sessions, Inputs, units, reviews and requests of the seeds
- [x] 12.4 `driveSession`, `driveChange`, `driveShaping` and `timelineCalls` for the technical checks; `seedTimeline` in the journey allowlist

## 13. Technical checks

Blocked by: 11, 12

- [x] 13.1 Live updates and the stream count
- [x] 13.2 Request budget
- [x] 13.3 Remote behaviour: single-flight actions, refusals, malformed arguments, 404
- [x] 13.4 Rendering checks: markup, live kinds, inert related rows, and the unclickable chip test moved to a kind without a dialog

## 14. User journeys, docs and the full gate

Blocked by: 11, 12

- [x] 14.1 Change dialog journeys
- [x] 14.2 Shaping and session journeys
- [x] 14.3 Action and link journeys; replace `Row opens the change page` in `board-changes.journey.ts`
- [x] 14.4 Record with `--workers 1`, commit `.e2e/cache/`, replay strictly
- [x] 14.5 Update the design docs where this change settled something else
- [x] 14.6 Scenario ↔ journey matrix in `apply.md`; `task check`, `task e2e:technical:replay`, `task e2e:journeys:replay`
