# Verification Report

**Change**: `ui-timelines`
**Verified at**: `2026-12-24 11:22`
**Iteration**: `2`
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

65 requirements. Status comes from reading the code. A W or S number names an issue below. Two passes carry a doubt that is judged a warning: W2 (`Tool call detail`) and W3 (`Two-panel dialog layout`).

Paths: `T/` = `apps/web/src/lib/features/timelines/`, `D/` = `apps/web/src/lib/features/dialogs/`, `C/` = `apps/web/src/lib/server/composition/`, `sp/` = `packages/session-pool/src/`. In the packages table, other paths are relative to `packages/`. A bare file name lies in the folder named before it.

### UI

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| Change dialog | ADDED | Pass | `T/kinds.ts:9`; `T/components/ChangeMain.svelte:20-27`; `T/domain/related.ts:112-132`; `TimelineRelated.svelte:20-36` |
| Change related items | ADDED | Pass | `related.ts:42-51,71-109`; `related-items.ts:35-48` |
| Change timeline rows | ADDED | Pass | `change-rows.ts:47-75,138-167`; `TimelineRow.svelte:25-43` |
| Phase row outcome | ADDED | Pass | `change-rows.ts:40-45` |
| Requests and change reviews on their phase | ADDED | Pass | `change-rows.ts:83-119`; `request-row.ts:34-58`; `review-row.ts:19-36` |
| Unit steps | ADDED | Pass | `unit-lines.ts:135-160`; `UnitLine.svelte:23-49` |
| Unit step names | ADDED | Pass | `unit-lines.ts:43-47,98-117`; `UnitStep.svelte:30-32` |
| Units without steps | ADDED | Pass | `unit-lines.ts:119-133,149-150`; `change-rows.ts:163` |
| Expected steps | ADDED | Pass | `expected.ts:10-19`; `timeline.service.ts:102-114`; `Timeline.svelte:20-26` |
| Row details | ADDED | Pass | `RowDetail.svelte:21-31`; `DetailBlocks.svelte:40-47`; `use-timeline-panel.svelte.ts:50-54` |
| Row detail content | ADDED | Pass | `row-detail.ts:16-19,82-136`; `receipt-report.ts:17-48` |
| Replaced documents | ADDED | Pass | `row-detail.ts:21-39`; `change-steps.ts:15-16`; `shaping-row-detail.ts:44-48` |
| Waiting requests on rows | ADDED | Pass | `request-row.ts:52,61-65`; `TimelineRow.svelte:36,46-51` |
| Timelines update live | ADDED | Pass | `timeline-stamps.ts:74-126`; `use-live-refresh.svelte.ts:40-61`; `timelines.remote.ts` adds no `query.live` |
| Shaping dialog | ADDED | Pass | `ShapingMain.svelte:25-37`; `shaping-related.ts:99-122`; `kinds.ts:10` |
| Shaping timeline | ADDED | Pass | `shaping-rows.ts:45-100`; `timeline.service.ts:136` |
| Shaping thread | ADDED | Pass | `ShapingThread.svelte:22-72`; `session-reads.ts:99-121` |
| Session dialog | ADDED | Pass | `SessionHeader.svelte:23-32`; `session-view.ts:20-33`; `related.ts:137-142`; `dialog-of.ts:7` |
| Session labels | ADDED | Pass | `session-label.ts:10-40`; `timeline.service.ts:97-98` |
| Session activity | ADDED | Pass | `ActivityRow.svelte:25-47`; `ToolDetail.svelte:26-55`; no `{@html}` under `apps/web/src/lib` |
| Activity pages | ADDED | Pass | `session-reads.ts:20,70-85`; `activity-log.ts:8-22` |
| Session Inputs | ADDED | Pass | `session-reads.ts:93-97`; `input-view.ts:5-13`; `InputItem.svelte:18-36` |
| Pause and resume a change | ADDED | Pass | `actions.ts:11-22` |
| Interrupt a change | ADDED | Pass | `actions.ts:19`; `timeline-actions.ts:57-67`; `packages/session-pool/src/server/interrupt.ts` |
| New session of a change | ADDED | Pass | `action-view.ts:19-37`; `timeline-actions.ts:80-84` |
| New session of a Shaping | ADDED | Pass | `actions.ts:29-35`; `timeline-actions.ts:91-114` |
| Stop a subagent | ADDED | Pass | `actions.ts:37-44`; `SessionHeader.svelte:33-47`; `timeline-actions.ts:129-140` |
| Refused actions | ADDED | Pass | `refusal.ts`; `ActionBar.svelte:53-55`; `use-timeline-actions.svelte.ts:36-47` |
| Timeline page links | ADDED | Pass | `item-page.ts:29-35`; `item-link.ts:4-5`; both `routes/projects/[project]/{changes,shapings}/.../+page.svelte:10` |
| Timeline remote functions | ADDED | Pass | `timelines.remote.ts:33-67`; `schemas/timeline.schema.ts:4-24` |
| Timeline action functions | ADDED | Pass | `timelines.remote.ts:70-88`; `schemas/timeline.schema.ts:26-32` |
| Timeline request budget | ADDED | Pass | `timeline-facts.ts:103-194`; `use-row-detail.svelte.ts:30` |
| Two-panel dialog layout | MODIFIED | Pass (W3, S5, S6) | Shell: `DialogFrame.svelte:26-54`, `RelatedPanel.svelte:15-28`, `RelatedRow.svelte:10-28`. Change, Shaping and session: `TimelineRelated.svelte:20-33`, `RelatedItem.svelte:41-56`, `ReferenceItem.svelte:22-42`. Delta operation: `spec-items.ts:47-61`. No state: `shaping-related.ts:51-54`, `RelatedItem.svelte:28`. Scenario and living sources: `spec-items.ts:29-41`, `shaping-related.ts:55-68` |
| Dialog kinds are registered | MODIFIED | Pass | `dialog-kind.ts:16-27`; `C/wire.ts:856-863`; `item.service.ts:31-35`; `DialogFrame.svelte:18-59` |
| Content changed banner | MODIFIED | Pass | `use-dialog-item.svelte.ts:51-58`; `DialogFrame.svelte:32-38` |
| Board rows open dialogs | ADDED | Pass | `BoardRow.svelte:12-24`; `board/domain/link-click.ts` |
| Board row links | REMOVED | Pass | `BoardRow.svelte:12` builds `?d=` links; the old routes only redirect; no `ViewPlaceholder` reference remains in `apps/web/src` |
| Seeding outside the agent | MODIFIED | Pass (W6) | `tests/repo/journeys-check.ts:5-24,95-108`; `tests/journeys/support/seed.ts:18-45,281-286`; no seed call after a user action found in `tests/journeys`; no environment branches; `releaseClone` only at `connections-projects.journey.ts:422` |
| Timelines wiring | ADDED | Pass | `C/wire-timelines.ts:30-78`; `C/compose.ts:390`; `C/wire.ts:863` |
| Session pool secrets and agent seam | ADDED | Pass | `C/wire-sessions.ts:130,188`; `dev-fixture/server/handles.ts:220`; `apps/web/vite.config.ts:9-26` |

### Packages

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| Tool call detail | ADDED (session-pool) | Pass (W2) | `sp/domain/tool-detail.ts:36-78`; `sp/store/session-repository.ts:203,268`; `migrations.ts:100` |
| Secrets are removed from activity | ADDED | Pass | `sp/server/activity-log.ts:12-72`; `sp/domain/redact.ts:2-64`; `sp/server/session-secrets.ts:9` |
| Waiting after an interrupt | ADDED | Pass | `sp/domain/hold.ts:11`; `sp/server/queued.ts:7-39`; `delivery.ts:13-25,64`; `interrupt.ts:114-137` |
| Scope of the wait | ADDED | Pass | `sp/server/interrupt.ts:51-137`; `sp/store/migrations.ts:100`; `reopen.ts:16` (no hold on successor) |
| Interrupt does not wait for the agent | ADDED | Pass | `sp/server/interrupt.ts:155-170`; `sp/acp/turns.ts:75-124` and `#run` |
| Subagents stop in the background | ADDED | Pass | `sp/server/interrupt.ts:17-45,139-145` |
| Inputs stored through the queue are delivered | ADDED | Pass | `sp/server/queued-events.ts:8`; `pool.ts:69`; `delivery.ts:56-80` |
| Shaping session ensure result | ADDED | Pass (S3) | `sp/server/shaping-sessions.ts:201-239` |
| Session read | ADDED | Pass | `sp/server/reads.ts:18-43`; `deps.ts:81-99` |
| Agent session updates over ACP | MODIFIED | Pass | `sp/acp/v1/decode.ts:73-110`; `acp/updates.ts:52-85`; `domain/stop-reason.ts`; `domain/usage-map.ts:19`; `acp/turns.ts` `#run`; `session-runtime.ts` `#onExit` |
| Input delivery through the pool | MODIFIED | Pass | `sp/server/enqueue.ts:9-44`; `apps/web/src/lib/server/composition/changes-adapters.ts:55`, `requests-adapters.ts:92` |
| Secrets stay out of logs | MODIFIED | Pass | `sp/server/activity-log.ts:32-56`; new log calls carry codes or error names (`interrupt.ts:22-44`, `delivery.ts:46,74`) |
| Session lifecycle states and events | MODIFIED | Pass | `sp/server/events.ts:28-72`; `state.ts:6-22`; `ending.ts:17-31`; `queued.ts:27`; `effort-apply.ts:42` |
| Interrupt and stop | MODIFIED | Pass | `sp/server/interrupt.ts:155-170`; `lifecycle.ts:11-38`; `opening.ts:42` |
| Resume after restart | MODIFIED | Pass | `sp/server/recovery.ts:39-130`; `queued.ts:34` |
| Session list reads | MODIFIED | Pass (W4) | `sp/server/reads.ts:8-70`; `sp/store/session-repository.ts:203-276`; `domain/activity.ts:26`; `server/events.ts:84-125` |
| Effort changes at milestones | MODIFIED | Pass | `sp/server/milestones.ts:15-90`; `effort-batch.ts:89-110`; `effort-apply.ts:8-60`; `effort-ask.ts:84`; `updates.ts:49-105` |
| Turns and steering | MODIFIED | Pass | `sp/acp/turns.ts:69-135`; `acp/v1/connection.ts:35,129-139`; `decode.ts:23-50`; `session-runtime.ts` `#newTurns` |
| Agent session updates | MODIFIED (domain-contracts) | Pass | `contracts/src/ports/agent-session/port.ts:69-95` |
| Domain event catalog | MODIFIED | Pass | `contracts/src/events/catalog.ts:34,174,242`; `reviews/src/server/rounds.ts:298`; `units/src/domain/evidence.ts:224`; `decider-system-one/src/server/decision-events.ts:73` |
| Delivery can be stopped between Inputs | ADDED (inputs) | Pass | `inputs/src/server/deliver.ts:66-70` |
| Writes stored with an Input | ADDED | Pass | `inputs/src/server/enqueue.ts:36-49` |
| Chat list read | MODIFIED (orchestrator) | Pass | `orchestrator/src/server/list.ts:12-45`; `store/chat-repository.ts:200-210`; `domain/cursor.ts` |
| Lists for the UI | MODIFIED (requests) | Pass | `requests/src/server/reads.ts:105-178`; `store/` `listWaiting`/`listByItem` at repository lines 104-121 |
| Shaping progress | MODIFIED (shaping) | Pass | `shapings/src/domain/records.ts:110-142`; `server/commands.ts:151`; `server/run-command.ts:132-138` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test: 200 of 200. Rows marked weak prove less than the scenario says.
- [x] The project test command was run fresh in this step

All runs on `a9721e29`, in the worktree:

| Command | Exit | Result |
|---|---|---|
| `task check` | 0 | lint, Rust, Go and web build green; unit 9314 pass, 4 skip, 0 fail |
| `task e2e:playwright` | 0 | 214 passed |
| `task e2e:journeys:replay` | 0 | 206 passed, no model call |

- A first Playwright call ended with exit 201 before any test ran: the journeys were running at the same time, and Vite refuses a second dev server in one worktree. The run above was made alone.
- The 4 skipped tests are the opt-in smoke tests with real agents. `task test:os` was not run.

### UI

`tc`, `ts`, `tse`, `ta` = `tests/journeys/timeline-{change,shaping,session,actions}.journey.ts`, `e2e/x` = `tests/e2e/x.e2e.ts`, `web/x` = `tests/web/timelines/x.test.ts`.

| Scenario | Test |
|---|---|
| Change dialog opens | tc "Change dialog / Change dialog opens": proves |
| Cost of the change | tc "Change dialog / Cost of the change": proves |
| Unknown change | tc "Change dialog / Unknown change": proves |
| Related items are grouped | tc "Change related items / Related items are grouped": proves |
| Loop shows as new rows | tc "Change timeline rows / Loop shows as new rows": proves |
| Abandoned change | web/change-rows "Abandoned change": proves |
| Gate answer on its phase | tc "…/ Gate answer on its phase": proves |
| Own answer is shown | web/change-rows "Own answer is shown": proves |
| Unit line expands to its steps | tc "Unit steps / …": proves |
| Steps stay with their build iteration | web/unit-lines, same name: proves |
| Two personas review a unit | web/unit-lines, same name: proves |
| Step opens its session | tc "Unit step names / Step opens its session": proves |
| Blocked unit is listed | web/unit-lines "Blocked unit is listed": proves |
| Remaining phases are muted | tc "Expected steps / …": proves presence, not styling |
| No expected steps outside a running flow | web/change-rows, same name: proves at function level |
| Row without data | tc "Row details / Row without data": proves |
| Expanded rows stay expanded | tc "Row details / Expanded rows stay expanded": proves |
| Red unit step shows its output | tc "Row detail content / …": proves |
| Merge conflict is the reason | web/row-detail, same name: proves |
| Review row shows its findings | web/row-detail, same name: proves |
| Earlier define row | tc "Replaced documents / Earlier define row": proves |
| Open question marks its row | tc "Waiting requests on rows / …": proves |
| New step appears live | e2e/timelines-live, same name: proves |
| Session state follows live | e2e/timelines-live, same name: proves |
| Dependency merged while the dialog is open | e2e/timelines-live, same name: proves |
| Shaping progress appears live | e2e/timelines-live, same name: proves |
| No stream per dialog | e2e/timelines-live, same name: proves |
| Shaping dialog opens | ts "Shaping dialog / Shaping dialog opens": proves |
| Outcome links the changes | ts "Shaping dialog / Outcome links the changes": proves |
| Request-changes round is a new row | ts "Shaping timeline / …": proves |
| Thread is read in the dialog | ts "Shaping thread / …": proves |
| Session opens from the change | tse "Session dialog / …": proves |
| Labels of sessions | web/session-label; web/timeline.service:257: prove |
| Diff of an edited file | tse "Session activity / Diff of an edited file": proves |
| Activity arrives live | e2e/timelines-live, same name: proves |
| Markup in agent output | e2e/timelines-render, same name: proves |
| Older activity loads on request | tse "Activity pages / …": proves |
| Burst larger than a page | web/activity-pages and web/activity-log, same name: prove |
| Input states | tse "Session Inputs / Input states": proves |
| Pause from the dialog | ta "Pause and resume a change / Pause from the dialog": proves |
| Resume from the dialog | ta "…/ Resume from the dialog": proves |
| Interrupt stops the turn | ta "Interrupt a change / …": proves |
| Interrupt without a running turn | web/timeline-actions; e2e/timelines-remote (409, no row): prove |
| Main session is replaced | ta "New session of a change / …": proves |
| Missing main session is opened | web/timeline-actions, same name: proves |
| Shaping session after repeated failures | ts "New session of a Shaping / …": proves |
| Shaping with a live session | web/timeline-actions; e2e/timelines-remote (409): prove |
| Stop closes the subagent | ta "Stop a subagent / …": proves |
| Main session cannot be stopped | web/timeline-actions; e2e/timelines-remote (409): prove |
| Change closed meanwhile | e2e/timelines-remote, same name: proves |
| Old change link opens the dialog | ta "Timeline page links / …": proves |
| Item of another project | e2e/timelines-remote, same name: proves |
| Malformed argument | e2e/timelines-remote, same name: proves |
| Action updates in the same request | e2e/timelines-remote, same name: proves |
| Unknown item | e2e/timelines-remote; web/timeline-actions: prove |
| Small and large timeline | e2e/timelines-request-count, same name: proves |
| Related groups in fixed order | e2e/dialogs "related groups in fixed order": proves |
| Related row content | e2e/dialogs "related row content": proves |
| Row of a kind without a dialog | e2e/dialogs:152 and :180: prove |
| Spec item without a living version | e2e/dialogs:165: proves |
| Living spec item as a source | web/related:189, web/timeline.service:529: **weak** (W5) |
| Unknown kind | e2e/dialogs "unknown kind": proves |
| Missing item | e2e/dialogs "missing item": proves |
| Development fixture kind | e2e/dialogs "fixture kind on the dev server"; e2e/binary "built binary has no fixture kind": prove |
| Kind with its own related panel | e2e/reference-chips:277: proves |
| Live kind reloads by itself | e2e/dialogs:141: proves |
| Version read without loading | `tests/web/dialogs/item.service.test.ts:86`: proves |
| Banner on change | e2e/live "banner on change": proves |
| Item removed while open | e2e/live "item removed while open": proves |
| Reload clears the banner | e2e/live "reload clears the banner": proves |
| Row opens the change dialog | `board-changes.journey.ts:92`: proves |
| Row opens the Shaping dialog | `board-shapings.journey.ts:30`: proves |
| Seed does not operate the UI | `tests/repo/journeys.test.ts:127`: **weak** (W6) |
| Usage is seeded through the fixture | `journeys.test.ts:161,169`: proves the refusal; the recording is covered only by journeys |
| Settings data is seeded through the fixture | `journeys.test.ts:165`: **weak** (W6) |
| Waiting requests are seeded through the fixture | `journeys.test.ts:179`: **weak** (W6) |
| Chat is seeded through the fixture | `journeys.test.ts:183`: **weak** (W6) |
| Clone progress is held by the fixture | `connections-projects.journey.ts` "Clone progress and Cancel / Progress is shown": proves |
| Timelines are seeded through the fixture | `journeys.test.ts:187`: **weak** alone (W6); `timeline-seed.test.ts` and the journeys add coverage |
| Timelines resolve | `tests/web/composition/timelines.test.ts` "Timelines resolve": proves |
| Forge token is redacted | `tests/web/composition/sessions.test.ts:184`: proves |

### Packages

`T/` = `packages/session-pool/tests/`; `contracts/`, `inputs/`, `orchestrator/`, `requests/` and `shapings/` are under `packages/`.

| Scenario | Test |
|---|---|
| Edited file is stored with its diff | `T/server/activity-detail.test.ts:43` |
| Long output keeps its end | `T/server/activity-detail.test.ts:62` |
| Many diffs are bounded | `T/server/activity-detail.test.ts:71` |
| Older rows have no detail | `T/store/migrations.test.ts:82` |
| Secret in a command's output | `T/server/activity-detail.test.ts:89` |
| Secret known after the launch | `T/server/activity-detail.test.ts:211` |
| Secret in a message and a permission title | `T/server/activity-detail.test.ts:219` |
| Short values are left alone | `T/server/activity-detail.test.ts:240` |
| Queued signal does not restart the session | `T/server/interrupt.test.ts:110` |
| Milestone queued before the interrupt waits | `T/server/interrupt.test.ts:123` |
| Instruction during the ending turn | `T/server/interrupt.test.ts:137`; `T/acp/turns.test.ts:687` |
| New instruction ends the wait | `T/server/interrupt.test.ts:184` |
| Wait survives a restart | `T/server/interrupt.test.ts:206` |
| Replacement does not wait | `T/server/interrupt.test.ts:230` |
| Interrupt of an idle session starts no wait | `T/server/interrupt.test.ts:240` |
| Earlier wait is kept | `T/server/interrupt.test.ts:248` |
| Turn ended just before the interrupt | `T/server/interrupt.test.ts:259` |
| Unanswered steering request | `T/server/interrupt.test.ts:415` |
| Second Input of a wake hangs | `T/server/interrupt.test.ts:425` |
| Agent finishes as the cancel arrives | `T/acp/turns.test.ts:611` |
| Late steering answer | `T/acp/turns.test.ts:625` |
| Late injected answer | `T/acp/turns.test.ts:676` |
| Hung subagent does not hold the interrupt | `T/server/interrupt.test.ts:504` |
| Queue-only instruction wakes an idle session | `T/server/queued-events.test.ts:40` |
| Queue-only instruction reaches a running session | `T/server/queued-events.test.ts:47` |
| Milestone still waits for its decision | `T/server/queued-events.test.ts:59` |
| Input of an unknown session | `T/server/queued-events.test.ts:86` |
| Ensure reports what it did | `T/server/shaping-sessions.test.ts:43` |
| One session is read | `T/server/reads.test.ts:53` |
| pi usage is read from its metadata | `T/domain/usage-map.test.ts:5` |
| Agent process dies | `T/acp/turns.test.ts:308` |
| Diff and output are mapped | `T/acp/turns.test.ts:799` (S1) |
| Failed call reports no diff | `T/acp/turns.test.ts:812` (S1) |
| Input reaches a running session at its next step | `tests/web/session-pool-acceptance.test.ts:123` (repo root); `T/server/inputs.test.ts:33` |
| Trigger is recorded with the Input | `T/server/inputs.test.ts:50` |
| Phase entry reaches the pool as a milestone | `tests/web/composition/milestones.test.ts:201` (weak, W7) |
| Repeated phase entry asks once | `tests/web/composition/milestones.test.ts:263` |
| Input without a trigger keeps the queue path | `tests/web/composition/milestones.test.ts:285` (weak, S2) |
| Pool refusal is the port's failure | `tests/web/composition/milestones.test.ts:394`; `requests/tests/server/input-effect.test.ts` "Missing session ends the effect" |
| Gate answer reaches the pool as a milestone | `tests/web/composition/milestones.test.ts:292` |
| Stuck answer reaches the pool as a milestone | `tests/web/composition/milestones.test.ts:328` |
| Secret variable is not logged | `T/server/assemble.test.ts:168` |
| Created and failed sessions publish events | `T/server/launch.test.ts:245` |
| Agent exits | `T/server/updates.test.ts:90` |
| Turn start and end publish the state | `T/server/updates.test.ts:31` |
| Interrupt stops subagents | `T/server/lifecycle.test.ts:83` (S2) |
| Token is refused after close | `tests/web/mcp-route.test.ts:205`; `T/server/lifecycle.test.ts:107` |
| Held Input survives an interrupt | `T/acp/turns.test.ts:290` |
| Stopping a pending session | `T/server/lifecycle.test.ts:128` |
| Stopped session refuses Inputs | `T/server/lifecycle.test.ts:117` |
| Stop while the agent is starting | `T/server/silent-start.test.ts:82` "Stop ends the session as closed" (weak, W7) |
| Dispose while the agent is starting | `T/server/silent-start.test.ts:141` "Dispose settles and keeps the session starting" |
| Pending session keeps its pack after a restart | `T/server/recovery.test.ts:311` |
| Restart delivers unread Inputs once | `T/server/recovery.test.ts:254`; `tests/web/session-pool-acceptance.test.ts:160` |
| Failed resume keeps Inputs | `T/server/recovery.test.ts:322` |
| Successor stored before the starting session fails | `T/server/recovery.test.ts:366` |
| Starting session fails without a successor | `T/server/recovery.test.ts:396` |
| List does not touch the agent | `T/server/reads.test.ts:36` |
| Activity pages by sequence | `T/server/reads.test.ts:111` |
| Activity events are coalesced | `T/server/updates.test.ts:110` |
| Newest rows first page | `T/testing/repository-contract.ts:295` |
| Detail is read by row | `T/server/reads.test.ts:93` |
| Milestone waits for the turn boundary | `T/server/milestones.test.ts:68` (weak, W7) |
| Flagged model is never changed | `T/server/milestones.test.ts:105` |
| Chat message never asks | `T/server/effort-batch.test.ts:186` |
| Chat trigger is delivered at once and decided at the step boundary | `T/server/effort-batch.test.ts:141` |
| Triggers of one step make one request | `T/server/effort-batch.test.ts:154` |
| Triggers during a running decision wait for the next boundary | `T/server/effort-batch.test.ts:166` |
| Milestone absorbs pending triggers | `T/server/milestones.test.ts:184` |
| Idle session decides at the first boundary of its turn | `T/server/effort-batch.test.ts:265` |
| Failed batch keeps the effort | `T/server/effort-batch.test.ts:281` |
| Subagent triggers are settled as kept | `T/server/effort-batch.test.ts:293` |
| Repeated trigger id makes no request | `T/server/effort-batch.test.ts:312` |
| Undecided trigger after a restart | `T/server/recovery.test.ts:476` |
| Same effort sends nothing | `T/server/effort-batch.test.ts:380`; `T/server/milestones.test.ts:128` |
| Cache loss is measured | `T/server/milestones.test.ts:146` |
| Steering agent takes the Input at its next step | `T/acp/turns.test.ts:34` |
| Steering stays on after an injected answer | `T/acp/turns.test.ts:110` |
| Idle answer starts a turn with the Input | `T/acp/turns.test.ts:459` "a prompt-required answer starts a turn with the Input" |
| Idle answer during a running prompt holds the Input | `T/acp/turns.test.ts:549` (weak, W7) |
| Agent-started turn is not prompted again | `T/acp/turns.test.ts:131` |
| Agent-started turn on an idle session is delivered once | `T/acp/turns.test.ts:532` (weak, W7) |
| Unknown steering answer holds Inputs | `T/acp/turns.test.ts:151` |
| Steering error answer holds Inputs | `T/acp/turns.test.ts:211` |
| Agent without steering gets the Input at the turn boundary | `T/acp/turns.test.ts:171` |
| Recorded pi-acp exchange decodes | `T/acp/fixtures.test.ts:107` |
| Recorded exchange matches pi-acp | `crates/pi-acp/tests/steering.rs:450` `recorded_exchange_matches_pi_acp` |
| Turn end carries usage | `contracts/tests/testing/agent-session.ts:80` "delivery to a running session steers without a second turn" |
| Permission update | `contracts/tests/ports/agent-session/fake.test.ts:123` |
| Tool call update carries its diff | `contracts/tests/ports/agent-session/fake.test.ts:140` |
| Catalog is closed and complete | `contracts/tests/events/catalog.test.ts:176` |
| Payloads carry their subjects | `contracts/tests/events/catalog.test.ts` typed `samples` and `:441` (mostly typecheck-level) |
| Session activity event | `contracts/tests/events/catalog.test.ts:374` |
| Handlers switch exhaustively | `contracts/tests/events/catalog.test.ts` `describeType`, `:503` (proved by typecheck) |
| Workflow outcome events | `contracts/tests/events/catalog.test.ts:419` |
| Input and routing events | `contracts/tests/events/catalog.test.ts:328` |
| Change lifecycle events | `contracts/tests/events/catalog.test.ts:289` |
| Request round events | `contracts/tests/events/catalog.test.ts:259` |
| Docs live signals | `contracts/tests/events/catalog.test.ts:386` |
| Shaping lifecycle events | `contracts/tests/events/catalog.test.ts:232` |
| Decider event with a tier move | `contracts/tests/events/catalog.test.ts:408` |
| Project removed event | `contracts/tests/events/catalog.test.ts:441` and the `project.removed` sample |
| Units changed event | `contracts/tests/events/catalog.test.ts:446` |
| Chat message event | `contracts/tests/events/catalog.test.ts:368` |
| Reviews changed event | `contracts/tests/events/catalog.test.ts:456` |
| Scouts changed event | `contracts/tests/events/catalog.test.ts:464` |
| Session state event | `contracts/tests/events/catalog.test.ts:475` |
| Check stops the batch | `inputs/tests/server/input-delivery.test.ts:81` |
| Caller's write commits with the Input | `inputs/tests/server/input-queue.test.ts:103` |
| Two pages | `orchestrator/tests/server/list.test.ts:22` |
| Routing in the list equals the routing log | `orchestrator/tests/server/list.test.ts:49` |
| Bad cursor and limit | `orchestrator/tests/server/list.test.ts:63` |
| Messages of one thread | `orchestrator/tests/server/list.test.ts:69` |
| Waiting list in one query | `requests/tests/server/reads.test.ts:87` |
| Requests of a change | `requests/tests/server/reads.test.ts:115` |
| One read for the dialog | `requests/tests/server/reads.test.ts:31` |
| Rows carry origin and answer | `requests/tests/server/reads.test.ts:142` |
| Own answer in a row | `requests/tests/server/reads.test.ts:160` |
| Progress during review | `shapings/tests/server/commands.test.ts:457` |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions D1 to D13 match the code. D13 was read, not observed.
- [x] Contracts in `plan.md`, with the deviations in `apply.md`, match the code; small gaps in the documents are S1 and S4.

Compared and matched:

- **`@livespec/contracts`:** `FileDiff`, `SessionUpdate` `tool-call`, `session.state-changed`, `ShapingStepEvent`
- **`changes`, `requests`, `orchestrator`, `inputs`:** `phaseEntryKey`, `RequestRow`, `listMessages`, `ChatStore.page`, `deliver`, `enqueue`
- **`session-pool`:** `saveTrigger`, the tool detail types and functions, `lineDiff`, `redactSecrets`, `heldInputs`, `ActivityRow`, `SessionView`, `SessionPool`, `SessionPoolDeps`, `SessionRecord`, `StatePatch`, `SessionsTables`, `ensure`
- **`apps/web`:** the dialog shell, view and body types, `TimelineStamps`, the services, remote functions, tokens, `UiAdapters` and fixture commands
- **Migration:** `202701030001_sessions_detail_and_hold` sorts after every other migration, also with `main` at `ba9328f9`

---

## 6. Clean Tree and Commit Range

- [x] Working tree was clean before this report was written

**Commit range**: `10f249ac..a9721e29` (122 commits, `main` at `7eec0e3a` included)

---

## Issues

### CRITICAL

None. C1 and C2 of iteration 1 are closed.

### WARNING

- **W1. `main` has moved.** `ba9328f9` (#362) is not merged and conflicts in `apps/web/src/lib/features/dev-fixture/server/fixture-reset.ts`. No requirement this change modifies was changed there. The results above do not cover the merged code. Merge `main`, update the delta, and run the whole gate again before finalize.
- **W2. Diff paths can stay absolute when the working directory goes through a symlink.** The agent is started in the resolved directory (`packages/session-pool/src/acp/session-runtime.ts:102`), but paths are made relative to the unresolved one (`server/watch.ts:20`, `domain/tool-detail.ts:36`). Confirmed by reading, not reproduced. Keep the resolved directory with the live session, and add a test with a symlinked directory.
- **W3. A Shaping source whose spec item is gone names its kind twice** (`requirement Requirement`) and is a button that opens "Not found", while the delta says it shows its kind alone (`T/domain/shaping-related.ts`, last return of `sourceItem`). Show it as plain text with the kind once.
- **W4. Added and removed counts are too high for an edit with several separate hunks:** `packages/session-pool/src/domain/line-diff.ts` treats everything between the first and the last changed line as changed. The plan's contract describes this, the spec does not. Use a real line diff, or state the approximation in the spec.
- **W5. No test opens the requirement dialog from a row in `Sources`.** Add one Playwright case.
- **W6. Seeding scenarios are proved only by the list of allowed function names** (`tests/repo/journeys.test.ts`), not by what the functions do, for example that `seedWaitingRequest` publishes `request.opened`. The gap is older than this change.
- **W7. Some `session-pool` tests prove less than their scenario:** later steering after a held Input (`tests/acp/turns.test.ts:532,549`), the order of effort request and delivery (`tests/web/composition/milestones.test.ts:201`, `tests/server/milestones.test.ts:68`), and that the starting agent is gone after a stop (`tests/server/silent-start.test.ts:82`).

### SUGGESTION

- **S1.** Correct `plan.md`: two ACP scenarios are in `acp/turns.test.ts`, two scenarios from `main` are not listed, and `item-link.ts` replaced `row-href.ts`.
- **S2.** Assert that `SessionPool.enqueue` is not called for an Input without a trigger, and the `interrupted` turn end in "Interrupt stops subagents".
- **S3.** Name in the spec that `ensure` answers `none` when a successor was stored but its handoff could not be queued.
- **S4.** Record the internal `redactPath` in `apply.md`.
- **S5.** The shell's `RelatedRow.svelte` shows an empty badge for an empty state. No current source has one.
- **S6.** A living requirement in `Sources` shows no state, because it has none in the docs. Say so in the spec.

---

## Overall Decision

- [ ] PASS
- [x] PASS_WITH_WARNINGS: proceed, noting W1 (merge `main` first) and W2 to W7
- [ ] FAIL

**Outcome**: `PASS_WITH_WARNINGS`

**Next step**: merge `main` and run the gate again (W1), then `/opsx-continue` in the worktree to create the finalize artifact, then `/opsx-archive`.
