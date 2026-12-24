# Verification Report

**Change**: `ui-timelines`
**Verified at**: `2026-12-24 22:08`
**Iteration**: `4`
**Verifier**: parent session (commands, adjudication) with two read-only `superspec.verifier` agents (code and test evidence)

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

```text
$ openspec validate ui-timelines
Change 'ui-timelines' is valid   (exit 0)
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 51 of 51

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: all have implementation evidence
- [x] REMOVED: `Board row links` is gone
- RENAMED: not applicable

67 requirements. Status comes from reading the code. A W or S number names an issue below; a pass with a W carries a doubt that is judged a warning. The verifiers compared every MODIFIED block with the living spec: nothing is lost by accident.

### UI

`T/` = `apps/web/src/lib/features/timelines/`, `D/` = `apps/web/src/lib/features/dialogs/`, `C/` = `apps/web/src/lib/server/composition/`. A bare file name lies in the folder named before it.

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| Change dialog | ADDED | Pass | `T/kinds.ts:9`, `T/components/ChangeMain.svelte:21-23`, `T/domain/related.ts:112`, `T/components/TimelineRelated.svelte:29,35` |
| Change related items | ADDED | Pass (W2) | `T/domain/related.ts:42,71,94`, `related-items.ts:33` |
| Change timeline rows | ADDED | Pass | `T/domain/change-rows.ts:63,138`, `T/components/TimelineRow.svelte:27` |
| Phase row outcome | ADDED | Pass | `T/domain/change-rows.ts:40` |
| Requests and change reviews on their phase | ADDED | Pass | `T/domain/change-rows.ts:83,101`, `request-row.ts:42,49`, `review-row.ts:21` |
| Unit steps | ADDED | Pass | `T/domain/unit-lines.ts:170`, `change-rows.ts:163` |
| Unit step names | ADDED | Pass | `T/domain/unit-lines.ts:45,66,80,127`, `T/components/UnitStep.svelte:31` |
| Units without steps | ADDED | Pass | `T/domain/unit-lines.ts:155,178` |
| Expected steps | ADDED | Pass | `T/domain/expected.ts:10`, `timeline.service.ts:102`, `T/components/Timeline.svelte:20` |
| Row details | ADDED | Pass | `T/components/TimelineRow.svelte:57`, `RowDetail.svelte:23`, `DetailBlocks.svelte:45` |
| Row detail content | ADDED | Pass | `T/domain/row-detail.ts:93,148`, `receipt-report.ts` (`redReport`) |
| Review and request row details | ADDED | Pass | `T/domain/row-detail.ts:108,128`, `shaping-row-detail.ts:58` |
| Replaced documents | ADDED | Pass (W3) | `T/domain/row-detail.ts:21`, `shaping-row-detail.ts:44`, `DetailBlocks.svelte:36` |
| Waiting requests on rows | ADDED | Pass | `T/domain/request-row.ts:49` and `withChildren`, `TimelineRow.svelte:36,47` |
| Timelines update live | ADDED | Pass (W1) | `T/server/timeline-stamps.ts:74`, `item.service.ts:31`, `T/hooks/use-live-refresh.svelte.ts` |
| Shaping dialog | ADDED | Pass | `T/components/ShapingMain.svelte:26-33`, `T/domain/shaping-related.ts:105` |
| Shaping timeline | ADDED | Pass | `T/domain/shaping-rows.ts:53,86` |
| Shaping thread | ADDED | Pass | `T/server/session-reads.ts:99`, `ShapingThread.svelte:30,43` |
| Session dialog | ADDED | Pass | `T/components/SessionMain.svelte:26-29`, `SessionHeader.svelte:32`, `dialog-of.ts:7`, `ReferenceChip.svelte:45` |
| Session labels | ADDED | Pass | `T/domain/session-label.ts:39`, `timeline.service.ts:89` |
| Session activity | ADDED | Pass | `T/components/ActivityRow.svelte:26,34,39,45`, `ToolDetail.svelte:29,49` |
| Activity pages | ADDED | Pass | `T/server/session-reads.ts:80`, `T/domain/activity-pages.ts:8`, `activity-log.ts:8` |
| Session Inputs | ADDED | Pass | `T/domain/input-view.ts`, `InputItem.svelte:21,29` |
| Pause and resume a change | ADDED | Pass | `T/domain/actions.ts:13` |
| Interrupt a change | ADDED | Pass (W1) | `T/domain/actions.ts:13`, `timeline-actions.ts:57`, `session-pool/src/server/interrupt.ts` |
| New session of a change | ADDED | Pass (W1) | `T/server/timeline-actions.ts:69,82`, `action-view.ts:19` |
| New session of a Shaping | ADDED | Pass | `T/domain/actions.ts:31`, `timeline-actions.ts:91,102` |
| Stop a subagent | ADDED | Pass | `T/domain/actions.ts:46`, `timeline-actions.ts:129`, `SessionHeader.svelte:42` |
| Refused actions | ADDED | Pass | `T/hooks/use-timeline-actions.svelte.ts:36`, `timeline-actions.ts:146`, `refusal.ts` |
| Timeline page links | ADDED | Pass | `T/server/item-page.ts:29`, `timelines.remote.ts:61` |
| Timeline remote functions | ADDED | Pass | `T/remote/timelines.remote.ts:33-61`, `timeline.schema.ts:10` onward |
| Timeline action functions | ADDED | Pass (W4) | `T/remote/timelines.remote.ts:70-88` |
| Timeline request budget | ADDED | Pass | `T/server/timeline-facts.ts:138`, `timeline.service.ts:67-89` |
| Two-panel dialog layout | MODIFIED | Pass | `D/components/RelatedRow.svelte:16`, `RelatedItem.svelte:28,46`, `spec-items.ts`, `shaping-related.ts:49` |
| Dialog kinds are registered | MODIFIED | Pass | `D/dialog-kind.ts:12,26`, `server/item-source.ts:8`, `item.service.ts:31`, `DialogFrame.svelte:48` |
| Content changed banner | MODIFIED | Pass | `D/hooks/use-dialog-item.svelte.ts:52` |
| Board rows open dialogs | ADDED | Pass | `features/board/components/BoardRow.svelte:12,23`, `board/domain/link-click.ts` |
| Board row links | REMOVED | Pass | `BoardRow.svelte:12`; both `routes/.../+page.svelte` call `useItemPage` |
| Seeding outside the agent | MODIFIED | Pass | `tests/journeys/support/seed.ts` (`seedTimeline`), `tests/repo/journeys-check.ts:15` |
| Timelines wiring | ADDED | Pass | `C/wire-timelines.ts:31,39,78`, `wire.ts:865`, `compose.ts:394` |
| Session pool secrets and agent seam | ADDED | Pass | `C/wire-sessions.ts:130,189`, `compose.ts:290,368` |
| Test determinism guards | MODIFIED | Pass | `tests/repo/determinism-scan.ts:538`, `test-determinism.test.ts` (R13) |

### Packages

`SP/` = `packages/session-pool/`, `P/` = `packages/`.

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| Tool call detail | ADDED (session-pool) | Pass | `SP/src/domain/tool-detail.ts:36-104`, `server/activity-log.ts:47-55`, `store/migrations.ts:108` |
| Secrets are removed from activity | ADDED (session-pool) | Pass | `SP/src/server/activity-log.ts:42-58`, `session-secrets.ts:9-13`, `domain/redact.ts:47-102` |
| Waiting after an interrupt | ADDED (session-pool) | Pass | `SP/src/server/interrupt.ts:79-137`, `domain/hold.ts:11-16`, `server/queued.ts:7-38`, `delivery.ts:13-25,62-70` |
| Scope of the wait | ADDED (session-pool) | Pass | `SP/src/server/interrupt.ts:51-67,120-135,159-163`, `store/migrations.ts:108`, `server/reopen.ts:16-34` |
| Interrupt does not wait for the agent | ADDED (session-pool) | Pass | `SP/src/server/interrupt.ts:154-169`, `acp/turns.ts:75-122,175-186` |
| Subagents stop in the background | ADDED (session-pool) | Pass | `SP/src/server/interrupt.ts:17-43,139-145` |
| Inputs stored through the queue are delivered | ADDED (session-pool) | Pass | `SP/src/server/queued-events.ts:8-12`, `pool.ts:74`, `delivery.ts:56-80` |
| Shaping session ensure result | ADDED (session-pool) | Pass | `SP/src/server/shaping-sessions.ts:201-240` |
| Session read | ADDED (session-pool) | Pass | `SP/src/server/reads.ts:18-43`, `pool.ts:104` |
| Agent session updates over ACP | MODIFIED (session-pool) | Pass | `SP/src/acp/v1/decode.ts:73-104`, `acp/updates.ts:52-85`, `acp/turns.ts:177-182` |
| Input delivery through the pool | MODIFIED (session-pool) | Pass | `SP/src/server/enqueue.ts:9-46`, `delivery.ts:56-80`, `apps/web/src/lib/server/composition/changes-adapters.ts:55-72`, `requests-adapters.ts:92-112` |
| Secrets stay out of logs | MODIFIED (session-pool) | Pass | `SP/src/server/activity-log.ts:45-55`, `watch.ts:20,35-41`, `interrupt.ts:22-24` |
| Session lifecycle states and events | MODIFIED (session-pool) | Pass | `SP/src/server/state.ts:14-22`, `open.ts:50`, `reopen.ts:37`, `queued.ts:27`, `effort-apply.ts:42`, `events.ts:28-46` |
| Interrupt and stop | MODIFIED (session-pool) | Pass | `SP/src/server/interrupt.ts:154-169`, `ending.ts:21-29`, `acp/turns.ts:146-147,168` |
| Resume after restart | MODIFIED (session-pool) | Pass | `SP/src/server/recovery.ts:50-97,134-137,149-197` |
| Session list reads | MODIFIED (session-pool) | Pass | `SP/src/server/reads.ts:8-65`, `store/session-repository.ts:201-275`, `server/events.ts:103-127` |
| Effort changes at milestones | MODIFIED (session-pool) | Pass | `SP/src/server/delivery.ts:31-44,62-70`, `milestones.ts:15,67`, `effort-batch.ts:89-106` |
| Turns and steering | MODIFIED (session-pool) | Pass | `SP/src/acp/turns.ts:107-188` |
| Agent session updates | MODIFIED (domain-contracts) | Pass | `P/contracts/src/ports/agent-session/port.ts:69-86`, `SP/src/acp/updates.ts:76-84` |
| Domain event catalog | MODIFIED (domain-contracts) | Pass | `P/contracts/src/events/catalog.ts:28-34,174-177,199-242` |
| Delivery can be stopped between Inputs | ADDED (inputs) | Pass | `P/inputs/src/server/deliver.ts:65-70`, `input-delivery.ts:36` |
| Writes stored with an Input | ADDED (inputs) | Pass | `P/inputs/src/server/enqueue.ts:28-49` |
| Chat list read | MODIFIED (orchestrator) | Pass | `P/orchestrator/src/server/list.ts:12-48`, `store/chat-repository.ts:200-210` |
| Lists for the UI | MODIFIED (requests) | Pass | `P/requests/src/server/reads.ts:134-178`, `getRequest` at `:105` |
| Shaping progress | MODIFIED (shaping) | Pass | `P/shapings/src/domain/records.ts:130-141`, `server/commands.ts:154`, `run-command.ts:145` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test: 220 of 220. Rows marked weak or partial prove less than the scenario says.
- [x] The project test command was run fresh in this step

| Command | Commit | Exit | Result |
|---|---|---|---|
| `task check` | `d79248c5` | 0 | lint, Rust, Go and web build green; unit 10,183 pass, 4 skip, 0 fail |
| `task e2e:technical:replay` | `d79248c5` | 0 | 216 passed |
| `task e2e:journeys:replay` | `a77310ce` | 0 | 206 passed |
| `bun test tests/repo` | `f590fc19` | 0 | run again because these tests read `openspec/` |

- The commits after `d79248c5` change only `openspec/`. `a77310ce` landed while the technical checks ran.
- The 4 skipped tests are the opt-in smoke tests with real agents. `task test:os` was not run.

### UI

`change.j`, `session.j`, `actions.j`, `shaping.j` = `tests/journeys/timeline-*.journey.ts`; `live.c`, `remote.c`, `render.c`, `count.c` = `tests/e2e/timelines-{live,remote,render,request-count}.check.ts`. Unit tests of `ui-timelines` are under `tests/web/timelines/`, the checks of `ui-shell-dialogs` under `tests/e2e/`, the tests of `user-journeys` in `tests/repo/journeys.test.ts` and those of `test-determinism` in `tests/repo/test-determinism.test.ts`, unless a row names another file.

| Scenario | Test |
|---|---|
| Change dialog opens | `change.j` "Change dialog / Change dialog opens": proves |
| Cost of the change | `change.j` "… / Cost of the change": proves |
| Unknown change | `change.j` "… / Unknown change": proves |
| Related items are grouped | `change.j` "Change related items / …": proves (three sessions seeded, not two) |
| Loop shows as new rows | `change.j` "Change timeline rows / …": proves |
| Abandoned change | `timelines/change-rows.test.ts:56`: proves |
| Cancelled review round | `change-rows.test.ts:162`, `unit-lines.test.ts:217`: proves |
| Gate answer on its phase | `change.j` "Requests and change reviews on their phase / …": proves |
| Own answer is shown | `change-rows.test.ts:97`: proves at data level |
| Unit line expands to its steps | `change.j` "Unit steps / …": proves |
| Steps stay with their build iteration | `unit-lines.test.ts:81`: proves |
| Two personas review a unit | `unit-lines.test.ts:64`: proves |
| Step opens its session | `change.j` "Unit step names / …": proves |
| Blocked unit is listed | `unit-lines.test.ts:99`: proves |
| Remaining phases are muted | `change.j` "Expected steps / …": proves the mark, not the styling |
| No expected steps outside a running flow | `change-rows.test.ts:87`: proves |
| Row without data | `change.j` "Row details / Row without data": proves |
| Expanded rows stay expanded | `change.j` "Row details / …": proves |
| Red unit step shows its output | `change.j` "Row detail content / …": proves |
| Merge conflict is the reason | `row-detail.test.ts:63`: proves |
| Review row shows its findings | `row-detail.test.ts:161`: proves |
| Notes of a changes request | `row-detail.test.ts:415`: proves (S2) |
| Earlier define row | `change.j` "Replaced documents / …": proves |
| Open question marks its row | `change.j` "Waiting requests on rows / …": proves |
| New step appears live | `live.c:47`: proves |
| Session state follows live | `live.c:57`: proves |
| Dependency merged while the dialog is open | `live.c:70`: proves |
| Shaping progress appears live | `live.c:84`: proves |
| No stream per dialog | `live.c:158`: proves |
| Shaping dialog opens | `shaping.j` "Shaping dialog / Shaping dialog opens": proves |
| Outcome links the changes | `shaping.j` "… / Outcome links the changes": partial (S4) |
| Request-changes round is a new row | `shaping.j` "Shaping timeline / …": proves |
| Thread is read in the dialog | `shaping.j` "Shaping thread / …": proves |
| Session opens from the change | `session.j` "Session dialog / …": proves |
| Labels of sessions | `session-label.test.ts:41`, `timeline.service.test.ts:268`: proves |
| Diff of an edited file | `session.j` "Session activity / …": proves |
| Activity arrives live | `live.c:94`: proves |
| Markup in agent output | `render.c:85`: proves |
| Older activity loads on request | `session.j` "Activity pages / …": proves |
| Burst larger than a page | `activity-pages.test.ts:18`, `activity-log.test.ts` "Burst larger than a page": proves |
| Input states | `session.j` "Session Inputs / …": proves |
| Pause from the dialog | `actions.j` "Pause and resume a change / Pause …": proves |
| Resume from the dialog | `actions.j` "… / Resume …": proves |
| Interrupt stops the turn | `actions.j` "Interrupt a change / …": proves |
| Interrupt without a running turn | `timeline-actions.test.ts:125`, `remote.c:159`: proves |
| Main session is replaced | `actions.j` "New session of a change / …": proves |
| Missing main session is opened | `timeline-actions.test.ts:144`: proves |
| Shaping session after repeated failures | `shaping.j` "New session of a Shaping / …": proves |
| Shaping with a live session | `timeline-actions.test.ts:209`, `remote.c:168`: proves |
| Stop closes the subagent | `actions.j` "Stop a subagent / …": proves |
| Main session cannot be stopped | `timeline-actions.test.ts:274`, `remote.c:181`: proves |
| Change closed meanwhile | `remote.c:120`: proves |
| Old change link opens the dialog | `actions.j` "Timeline page links / …": proves |
| Item of another project | `remote.c:70`: proves |
| Malformed argument | `remote.c:103`: proves |
| Action updates in the same request | `remote.c:39`: proves |
| Unknown item | `remote.c:114`: proves |
| Small and large timeline | `count.c:130`, `timeline.service.test.ts:91`: proves |
| Related groups in fixed order | `dialogs.check.ts:58`: proves |
| Related row content | `dialogs.check.ts:67`: proves |
| Row of a kind without a dialog | `dialogs.check.ts:191`, `:202`: proves |
| Spec item without a living version | `dialogs.check.ts:214`: proves |
| Living spec item as a source | `dialogs.check.ts:225`, `tests/web/timelines/timeline.service.test.ts:611`: proves |
| Unknown kind | `dialogs.check.ts:75`: proves |
| Missing item | `dialogs.check.ts:82`: proves |
| Development fixture kind | `binary.check.ts:70`, `dialogs.check.ts:52`: exists |
| Kind with its own related panel | `reference-chips.check.ts:356`: proves |
| Live kind reloads by itself | `dialogs.check.ts:181`: proves; the single stream is covered by `live.c:158` |
| Version read without loading | `tests/web/dialogs/item.service.test.ts:86`: proves |
| Banner on change | `live.check.ts:94`: exists |
| Item removed while open | `live.check.ts:104`: exists |
| Reload clears the banner | `live.check.ts:114`: exists |
| Row opens the change dialog | `tests/journeys/board-changes.journey.ts:82`: proves |
| Row opens the Shaping dialog | `tests/journeys/board-shapings.journey.ts:31`: proves |
| Seed does not operate the UI | `:274`: weak, nothing checks that a hook makes no click or input (not new) |
| Usage is seeded through the fixture | `:317`, `:325`: proves the allow-list |
| Settings data is seeded through the fixture | `:321`: proves the helper is accepted |
| Waiting requests are seeded through the fixture | `:335`: proves the helper is accepted |
| Chat is seeded through the fixture | `:339`: proves the helper is accepted |
| Clone progress is held by the fixture | `tests/journeys/connections-projects.journey.ts:410`: exists |
| Timelines are seeded through the fixture | `:343`, `tests/web/dev-fixture/timeline-seed.test.ts`: proves |
| Timelines resolve | `tests/web/composition/timelines.test.ts:74`: proves |
| Forge token is redacted | `tests/web/composition/sessions.test.ts:184`: proves (different token value) |
| New meaning-carrying timer is refused | `:27`, R1 `:567` |
| Navigation outside openPage is refused | `:215`, `:219`, R11 `:659` |
| Write then exec is refused | `:79`, R3 |
| Own web build in a test is refused | `:327` |
| Freed port is refused | `:43`, R2 |
| Unexplained timeout raise is refused | `:96`, R4 `:593` |
| Stale baseline entry is refused | `:532` |
| Fixture modes run at the default timeout | R4, `:604` |
| Wall-clock deadline in a timeout test is refused | `:233` |
| Injected deadline is accepted | `:241` |
| Deadline through a helper is refused | `:305` |
| Deadline through a helper is accepted with manual timers | `:315` |
| Timeout-only test is allowed with a reason | R6 `:608`, `:523`, `:532` |
| Nested task that may rebuild is refused | `:345` |
| Stale build stops the nested task | `tests/repo/prepared-build.test.ts:30` |
| Timer in a test helper outside the usual folders is refused | R1 `:567` (pattern `packages/*/tests/**`); no dedicated case |
| Guard pattern without files is refused | `tests/repo/helpers.test.ts:9` |
| Readiness check before hydration is refused | `:435`, R13 `:654`: proves |

### Packages

| Scenario | Test |
|---|---|
| Edited file is stored with its diff | `SP/tests/server/activity-detail.test.ts:43` |
| Long output keeps its end | `SP/tests/server/activity-detail.test.ts:66` |
| Many diffs are bounded | `SP/tests/server/activity-detail.test.ts:75` |
| Older rows have no detail | `SP/tests/store/migrations.test.ts:83` |
| Secret in a command's output | `SP/tests/server/activity-detail.test.ts:93` |
| Secret known after the launch | `SP/tests/server/activity-detail.test.ts:289` |
| Secret in a message and a permission title | `SP/tests/server/activity-detail.test.ts:297` |
| Short values are left alone | `SP/tests/server/activity-detail.test.ts:318` |
| Queued signal does not restart the session | `SP/tests/server/interrupt.test.ts:110` |
| Milestone queued before the interrupt waits | `SP/tests/server/interrupt.test.ts:123` |
| Instruction during the ending turn | `SP/tests/server/interrupt.test.ts:137`; `SP/tests/acp/turns.test.ts:687` (turn ends `interrupted`) |
| New instruction ends the wait | `SP/tests/server/interrupt.test.ts:184` |
| Wait survives a restart | `SP/tests/server/interrupt.test.ts:206` |
| Replacement does not wait | `SP/tests/server/interrupt.test.ts:230` |
| Interrupt of an idle session starts no wait | `SP/tests/server/interrupt.test.ts:240` |
| Earlier wait is kept | `SP/tests/server/interrupt.test.ts:248` |
| Turn ended just before the interrupt | `SP/tests/server/interrupt.test.ts:259` |
| Unanswered steering request | `SP/tests/server/interrupt.test.ts:415` |
| Second Input of a wake hangs | `SP/tests/server/interrupt.test.ts:425` |
| Agent finishes as the cancel arrives | `SP/tests/acp/turns.test.ts:611` |
| Late steering answer | `SP/tests/acp/turns.test.ts:625` |
| Late injected answer | `SP/tests/acp/turns.test.ts:676` |
| Hung subagent does not hold the interrupt | `SP/tests/server/interrupt.test.ts:504` |
| Queue-only instruction wakes an idle session | `SP/tests/server/queued-events.test.ts:40` |
| Queue-only instruction reaches a running session | `SP/tests/server/queued-events.test.ts:47` |
| Milestone still waits for its decision | `SP/tests/server/queued-events.test.ts:59` |
| Input of an unknown session | `SP/tests/server/queued-events.test.ts:86` |
| Ensure reports what it did | `SP/tests/server/shaping-sessions.test.ts:43` |
| One session is read | `SP/tests/server/reads.test.ts:53` |
| pi usage is read from its metadata | `SP/tests/acp/turns.test.ts:361` "pi usage is read from its metadata" |
| Agent process dies | `SP/tests/acp/turns.test.ts:308` |
| Diff and output are mapped | `SP/tests/acp/turns.test.ts:799` |
| Failed call reports no diff | `SP/tests/acp/turns.test.ts:812` |
| Input reaches a running session at its next step | `SP/tests/server/inputs.test.ts:33` |
| Trigger is recorded with the Input | `SP/tests/server/inputs.test.ts:50` |
| Phase entry reaches the pool as a milestone | `tests/web/composition/milestones.test.ts:204` |
| Repeated phase entry asks once | `tests/web/composition/milestones.test.ts:278` |
| Input without a trigger keeps the queue path | `tests/web/composition/milestones.test.ts:300` |
| Pool refusal is the port's failure | `tests/web/composition/milestones.test.ts:423`; `P/requests/tests/server/input-effect.test.ts:96-108` (logged) |
| Gate answer reaches the pool as a milestone | `tests/web/composition/milestones.test.ts:321` |
| Stuck answer reaches the pool as a milestone | `tests/web/composition/milestones.test.ts:357` |
| Secret variable is not logged | `SP/tests/server/assemble.test.ts:175` |
| Created and failed sessions publish events | `SP/tests/server/launch.test.ts:276` |
| Agent exits | `SP/tests/server/updates.test.ts:109` |
| Turn start and end publish the state | `SP/tests/server/updates.test.ts:32` |
| Interrupt stops subagents | `SP/tests/server/lifecycle.test.ts:86` |
| Token is refused after close | `SP/tests/server/lifecycle.test.ts:138`; `P/mcp/tests/server/mcp-handler.test.ts:164` |
| Held Input survives an interrupt | `SP/tests/acp/turns.test.ts:290` |
| Stopping a pending session | `SP/tests/server/lifecycle.test.ts:159` |
| Stopped session refuses Inputs | `SP/tests/server/lifecycle.test.ts:148` |
| Stop while the agent is starting | `SP/tests/server/silent-start.test.ts:82` "Stop ends the session as closed" |
| Dispose while the agent is starting | `SP/tests/server/silent-start.test.ts:141` "Dispose settles and keeps the session starting" |
| Pending session keeps its pack after a restart | `SP/tests/server/recovery.test.ts:313` |
| Restart delivers unread Inputs once | `SP/tests/server/recovery.test.ts:256` |
| Failed resume keeps Inputs | `SP/tests/server/recovery.test.ts:324` |
| Successor stored before the starting session fails | `SP/tests/server/recovery.test.ts:517` |
| Starting session fails without a successor | `SP/tests/server/recovery.test.ts:547` |
| List does not touch the agent | `SP/tests/server/reads.test.ts:36` |
| Activity pages by sequence | `SP/tests/server/reads.test.ts:111` |
| Activity events are coalesced | `SP/tests/server/updates.test.ts:129` |
| Newest rows first page | `SP/tests/testing/repository-contract.ts:325` |
| Detail is read by row | `SP/tests/server/reads.test.ts:93` |
| Milestone waits for the turn boundary | `SP/tests/server/milestones.test.ts:68` |
| Flagged model is never changed | `SP/tests/server/milestones.test.ts:105` |
| Chat message never asks | `SP/tests/server/effort-batch.test.ts:186` |
| Chat trigger is delivered at once and decided at the step boundary | `SP/tests/server/effort-batch.test.ts:141` |
| Triggers of one step make one request | `SP/tests/server/effort-batch.test.ts:154` |
| Triggers during a running decision wait for the next boundary | `SP/tests/server/effort-batch.test.ts:166` |
| Milestone absorbs pending triggers | `SP/tests/server/milestones.test.ts:184` |
| Idle session decides at the first boundary of its turn | `SP/tests/server/effort-batch.test.ts:265` |
| Failed batch keeps the effort | `SP/tests/server/effort-batch.test.ts:281` |
| Subagent triggers are settled as kept | `SP/tests/server/effort-batch.test.ts:293` |
| Repeated trigger id makes no request | `SP/tests/server/effort-batch.test.ts:312` |
| Undecided trigger after a restart | `SP/tests/server/recovery.test.ts:664` |
| Same effort sends nothing | `SP/tests/server/effort-batch.test.ts:380` |
| Cache loss is measured | `SP/tests/server/milestones.test.ts:146` |
| Steering agent takes the Input at its next step | `SP/tests/acp/turns.test.ts:34` |
| Steering stays on after an injected answer | `SP/tests/acp/turns.test.ts:110` |
| Idle answer starts a turn with the Input | `SP/tests/acp/turns.test.ts:459` "a prompt-required answer starts a turn with the Input" |
| Idle answer during a running prompt holds the Input | `SP/tests/acp/turns.test.ts:549` "a prompt-required answer during a running prompt holds the Input"; `:565` (steering stays on) |
| Agent-started turn is not prompted again | `SP/tests/acp/turns.test.ts:131` |
| Agent-started turn on an idle session is delivered once | `SP/tests/acp/turns.test.ts:532` "a started-new-turn answer after the prompt returned warns and starts no turn"; `:565` |
| Unknown steering answer holds Inputs | `SP/tests/acp/turns.test.ts:151` |
| Steering error answer holds Inputs | `SP/tests/acp/turns.test.ts:211` |
| Agent without steering gets the Input at the turn boundary | `SP/tests/acp/turns.test.ts:171` |
| Recorded pi-acp exchange decodes | `SP/tests/acp/fixtures.test.ts:107` |
| Recorded exchange matches pi-acp | `crates/pi-acp/tests/steering.rs:450` `recorded_exchange_matches_pi_acp` |
| Turn end carries usage | `P/contracts/tests/testing/agent-session.ts:80` "delivery to a running session steers without a second turn" |
| Permission update | `P/contracts/tests/ports/agent-session/fake.test.ts:123` |
| Tool call update carries its diff | `P/contracts/tests/ports/agent-session/fake.test.ts:140` |
| Catalog is closed and complete | `P/contracts/tests/events/catalog.test.ts:176` |
| Payloads carry their subjects | `P/contracts/tests/events/catalog.test.ts` typed `samples` map and `:232-507` |
| Session activity event | `P/contracts/tests/events/catalog.test.ts:374` |
| Handlers switch exhaustively | `P/contracts/tests/events/catalog.test.ts:112-171` (`assertNever`, typecheck) |
| Workflow outcome events | `P/contracts/tests/events/catalog.test.ts:419` |
| Input and routing events | `P/contracts/tests/events/catalog.test.ts:328` |
| Change lifecycle events | `P/contracts/tests/events/catalog.test.ts:289` |
| Request round events | `P/contracts/tests/events/catalog.test.ts:259` |
| Docs live signals | `P/contracts/tests/events/catalog.test.ts:386` |
| Shaping lifecycle events | `P/contracts/tests/events/catalog.test.ts:232` |
| Decider event with a tier move | `P/contracts/tests/events/catalog.test.ts:408` |
| Project removed event | `P/contracts/tests/events/catalog.test.ts:13` (sample) and `:441` |
| Units changed event | `P/contracts/tests/events/catalog.test.ts:446` |
| Chat message event | `P/contracts/tests/events/catalog.test.ts:368` |
| Reviews changed event | `P/contracts/tests/events/catalog.test.ts:456` |
| Scouts changed event | `P/contracts/tests/events/catalog.test.ts:464` |
| Session state event | `P/contracts/tests/events/catalog.test.ts:475` |
| Check stops the batch | `P/inputs/tests/server/input-delivery.test.ts:81` |
| Caller's write commits with the Input | `P/inputs/tests/server/input-queue.test.ts:103` |
| Two pages | `P/orchestrator/tests/server/list.test.ts:22` |
| Routing in the list equals the routing log | `P/orchestrator/tests/server/list.test.ts:49` |
| Bad cursor and limit | `P/orchestrator/tests/server/list.test.ts:63` |
| Messages of one thread | `P/orchestrator/tests/server/list.test.ts:69` |
| Waiting list in one query | `P/requests/tests/server/reads.test.ts:87` |
| Requests of a change | `P/requests/tests/server/reads.test.ts:115` |
| One read for the dialog | `P/requests/tests/server/reads.test.ts:31` |
| Rows carry origin and answer | `P/requests/tests/server/reads.test.ts:142` |
| Own answer in a row | `P/requests/tests/server/reads.test.ts:160` |
| Progress during review | `P/shapings/tests/server/commands.test.ts:530` "progress during review" |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions D1 to D13 match the code. Not verified: "no enabled model" of D13. D3 needs one word (S5).
- [x] Contracts in `plan.md`, with the deviations in `apply.md`, match the code. One export is not listed (S7). The argument schemas of the fixture commands were not opened.
- [x] The owner approved every public deviation.

`202701040002_sessions_detail_and_hold` sorts after every other migration, also with `origin/main` at `b16474c6`.

---

## 6. Clean Tree and Commit Range

- [x] Working tree was clean before this report was written

**Commit range**: `9c0ff98b..f590fc19` (137 commits, linear on `origin/main` `b16474c6`)

---

## Issues

### CRITICAL

None. C1 of iteration 3 is closed.

### WARNING

- **W1. After a restart replaced a main session that was still starting, the change keeps the old session's id.** The dialog then offers no `Interrupt`, and the changes service answers ok without stopping the successor. The cause is in `packages/changes` on `main`; the UI should not repair it alone. Tracked in #388.
- **W2. `Origin` leaves out issues linked from the chat**, which the board shows. The spec says "the issues it covers", so the text holds. Tracked in #353.
- **W3. The row of a Shaping brief shows only part of the brief:** scope, constraints, open questions, priority, dependencies and covered issues are missing (`T/domain/shaping-row-detail.ts`). Tracked in #389.
- **W4. Opening a missing main session is recorded as `application`,** although the user pressed `New session` (`packages/changes/src/server/start.ts`). Tracked in #389.

### SUGGESTION

- **S1.** Hide the empty badge of `D/components/RelatedRow.svelte`, as `RelatedItem.svelte` does. No current source has an empty state there.
- **S2.** Name the test of "Notes of a changes request" after its scenario.
- **S3.** No browser test clicks a `session` reference chip; the mapping is unit-tested.
- **S4.** "Outcome links the changes" opens a change only from `Outcome`, not from the group `Changes`.
- **S5.** D3 says the event is published inside the session's chain; `undoWait` publishes outside it. Write "mostly", as the code comment does.
- **S6.** Say in "Secrets are removed from activity" that shorter forms of a long secret path are replaced too.
- **S7.** List the new export `EnqueueOptions` of `@livespec/inputs` in the contracts.
- **S8.** The type of `session.state-changed` accepts both ids; `never` fields would enforce exactly one.
- **S9.** Four older `session-pool` and composition tests prove less than their scenario: `lifecycle.test.ts:138`, `milestones.test.ts:68`, `recovery.test.ts:256` and `tests/web/composition/milestones.test.ts:204`.

---

## Overall Decision

- [ ] PASS
- [x] PASS_WITH_WARNINGS: proceed, noting W1 to W4, each with an issue
- [ ] FAIL

**Outcome**: `PASS_WITH_WARNINGS`

**Next step**: `/opsx-continue` in the worktree to create the finalize artifact, then `/opsx-archive`. Fetch `origin/main` first: a new migration there means another rename.
