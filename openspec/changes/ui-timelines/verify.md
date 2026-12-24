# Verification Report

**Change**: `ui-timelines`
**Verified at**: `2026-12-24 09:57`
**Iteration**: `1`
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

- [ ] ADDED / MODIFIED: 62 of 64 pass, 2 fail on a clause of their text (C1, C2)
- [x] REMOVED: `Board row links` is gone
- RENAMED: not applicable

Status comes from reading the code. Paths: `T/` = `apps/web/src/lib/features/timelines/`, `D/` = `apps/web/src/lib/features/dialogs/`, `C/` = `apps/web/src/lib/server/composition/`, `SP` = `packages/session-pool/src`; a bare file name lies in the folder named before it.

### UI

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| **ui-timelines** | | | |
| Change dialog | ADDED | Pass | `T/kinds.ts:9`; `ChangeMain.svelte`; `TimelineRelated.svelte:20,35` |
| Change related items | ADDED | Pass | `T/domain/related.ts:42,71,94,112`; `related-items.ts:35` |
| Change timeline rows | ADDED | Pass | `T/domain/change-rows.ts:63,138` |
| Phase row outcome | ADDED | Pass | `change-rows.ts:40` |
| Requests and change reviews on their phase | ADDED | Pass | `change-rows.ts:83,101`; `request-row.ts`; `review-row.ts` |
| Unit steps | ADDED | Pass | `unit-lines.ts:141`; `UnitLine.svelte` |
| Unit step names | ADDED | Pass | `unit-lines.ts:43,98`; `UnitStep.svelte` |
| Units without steps | ADDED | Pass | `change-rows.ts:163`; `unit-lines.ts:126,141` |
| Expected steps | ADDED | Pass | `expected.ts:10`; `timeline.service.ts:102`; `Timeline.svelte:20` |
| Row details | ADDED | Pass | `TimelineRow.svelte:57`; `RowDetail.svelte`; `DetailBlocks.svelte` |
| Row detail content | ADDED | Pass (an amended contract reads "replaced") | `row-detail.ts:96,108,128`; `receipt-report.ts:27` |
| Replaced documents | ADDED | Pass | `row-detail.ts:21`; `change-steps.ts`; `shaping-row-detail.ts` |
| Waiting requests on rows | ADDED | Pass | `request-row.ts`; `TimelineRow.svelte:36,46` |
| Timelines update live | ADDED | Pass | `timeline-stamps.ts:74`; `item-sources.ts:30`; `timeline.remote.ts` adds no `query.live` |
| Shaping dialog | ADDED | Pass | `T/kinds.ts:10`; `ShapingMain.svelte:29,31`; `shaping-related.ts:79` |
| Shaping timeline | ADDED | Pass | `shaping-rows.ts:53,86` |
| Shaping thread | ADDED | Pass | `session-reads.ts:99`; `ShapingThread.svelte:28,41` |
| Session dialog | ADDED | Pass | `SessionMain.svelte`; `SessionHeader.svelte:32`; `references/domain/dialog-of.ts` (`SAME_NAME`) |
| Session labels | ADDED | Pass | `session-label.ts:27`; `timeline.service.ts:89` |
| Session activity | ADDED | Pass | `ActivityRow.svelte:25,45,47`; `ToolDetail.svelte`; no `{@html}` found |
| Activity pages | ADDED | Pass | `session-reads.ts:80`; `activity-pages.ts:8`; `activity-log.ts:8` |
| Session Inputs | ADDED | Pass | `session-reads.ts:93`; `InputItem.svelte:21,34` |
| Pause and resume a change | ADDED | Pass | `actions.ts:11` |
| Interrupt a change | ADDED | Pass (D10 accepts a turn-ending race) | `actions.ts:11`; `timeline-actions.ts:57`; `session-pool/src/server/interrupt.ts:139-154` |
| New session of a change | ADDED | Pass | `timeline-actions.ts:69`; `action-view.ts:19` |
| New session of a Shaping | ADDED | Pass | `actions.ts:29`; `timeline-actions.ts:102` |
| Stop a subagent | ADDED | Pass | `actions.ts:37,44`; `timeline-actions.ts:129`; `session-pool/src/server/lifecycle.ts:23-38` |
| Refused actions | ADDED | Pass | `use-timeline-actions.svelte.ts:36-37`; `ActionBar.svelte` |
| Timeline page links | ADDED | Pass | `item-page.ts:29`; `timelines.remote.ts:61`; both `+page.svelte` routes |
| Timeline remote functions | ADDED | Pass | `timelines.remote.ts:33-61`; `timeline.schema.ts` |
| Timeline action functions | ADDED | Pass (409 untested, W3) | `timelines.remote.ts:70-84` |
| Timeline request budget | ADDED | Pass | `timeline-facts.ts`; `use-first-reads.svelte.ts` |
| **ui-shell-dialogs** | | | |
| Two-panel dialog layout | MODIFIED | **Fail** (row kind and state, W1) | layout and clickability hold: `RelatedRow.svelte:16`, `RelatedItem.svelte:46` |
| Dialog kinds are registered | MODIFIED | Pass | `dialog-kind.ts:22,26`; `item.service.ts:31`; `DialogFrame.svelte:48`; `C/wire.ts:863` |
| Content changed banner | MODIFIED | Pass | `use-dialog-item.svelte.ts:52` |
| **ui-board** | | | |
| Board rows open dialogs | ADDED | Pass | `BoardRow.svelte:12,23`; `T/domain/item-link.ts`; `board/domain/link-click.ts` |
| Board row links | REMOVED | Pass (old behaviour gone) | rows use `itemLink`; no page href found; old routes redirect; `ViewPlaceholder` deleted |
| **user-journeys** | | | |
| Seeding outside the agent | MODIFIED | **Fail** (allowlist and placement, W2) | `tests/repo/journeys-check.ts`; `tests/journeys/support/seed.ts` |
| **composition-root** | | | |
| Timelines wiring | ADDED | Pass | `C/wire-timelines.ts:30,38,76`; `C/compose.ts:390`; `C/wire.ts:863` |
| Session pool secrets and agent seam | ADDED | Pass | `C/compose.ts:287,365`; `C/wire-sessions.ts:130`; `dev-fixture/server/handles.ts:220` |

### Packages

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| session-pool: Tool call detail | ADDED | Pass | `SP/domain/tool-detail.ts:4-99`; `server/activity-log.ts:32-57`; `store/migrations.ts:100-106` |
| session-pool: Secrets are removed from activity | ADDED | Pass | `SP/domain/redact.ts:2-59`; `server/session-secrets.ts:9`; `activity-log.ts:39-67`; `server/watch.ts:20` |
| session-pool: Waiting after an interrupt | ADDED | Pass | `SP/domain/hold.ts:11`; `server/queued.ts:7-38`; `delivery.ts:18-22,64` |
| session-pool: Scope of the wait | ADDED | Pass | `interrupt.ts:53-56,114-163`; `store/session-repository.ts:157-168`; `queued.ts:34-38` |
| session-pool: Interrupt does not wait for the agent | ADDED | Pass | `interrupt.ts:154-163`; `acp/turns.ts:75-88,107-121,178-186` |
| session-pool: Subagents stop in the background | ADDED | Pass | `interrupt.ts:15-43,133-138` (`stopInBackground`), `165-166` |
| session-pool: Inputs stored through the queue are delivered | ADDED | Pass | `server/queued-events.ts:8-11`; `pool.ts` (`subscribeQueuedInputs`); `enqueue.ts:22-44` |
| session-pool: Shaping session ensure result | ADDED | Pass | `server/shaping-sessions.ts:43,201-240` |
| session-pool: Session read | ADDED | Pass | `server/reads.ts:18-44`; `deps.ts:81-124` |
| session-pool: Agent session updates over ACP | MODIFIED | Pass | `acp/updates.ts:55-85`; `acp/v1/decode.ts:73-107`; `acp/turns.ts:178`; `domain/stop-reason.ts`; `domain/usage-map.ts` |
| session-pool: Input delivery through the pool | MODIFIED | Pass | `server/enqueue.ts:17-46`; `apps/web/src/lib/server/composition/changes-adapters.ts:55`, `requests-adapters.ts:92-110` |
| session-pool: Secrets stay out of logs | MODIFIED | Pass | `acp/adapter.ts:123-125`; `server/interrupt.ts:22-41` (code and name only); `activity-log.ts:39` |
| session-pool: Session lifecycle states and events | MODIFIED | Pass | `server/state.ts`; `events.ts:25-46`; `ending.ts:16-31`; `effort-apply.ts:42`; `queued.ts:27` |
| session-pool: Interrupt and stop | MODIFIED | Pass | `interrupt.ts:154-169`; `lifecycle.ts:11-38`; `acp/turns.ts:146-148` |
| session-pool: Resume after restart | MODIFIED | Pass | `server/recovery.ts:39-106,118-131` |
| session-pool: Session list reads | MODIFIED | Pass | `server/reads.ts:8-68`; `store/session-repository.ts:203-277`; `events.ts:84-133` |
| session-pool: Effort changes at milestones | MODIFIED | Pass | `server/delivery.ts:27-47`; `milestones.ts`; `effort-batch.ts`; `effort-apply.ts`; `effort-ask.ts`; `updates.ts:49-56,97,105` |
| session-pool: Turns and steering | MODIFIED | Pass | `acp/turns.ts:66-188`; `acp/v1/connection.ts:35,128-140`; `acp/v1/decode.ts:23-50` |
| domain-contracts: Agent session updates | MODIFIED | Pass | `ports/agent-session/port.ts:69-85` |
| domain-contracts: Domain event catalog | MODIFIED | Pass | `catalog.ts` (50 types; 174-177, 242); `packages/reviews/src/server/rounds.ts:298`; `packages/units/src/domain/evidence.ts:224` |
| inputs: Delivery can be stopped between Inputs | ADDED | Pass | `packages/inputs/src/server/deliver.ts:66-70` |
| inputs: Writes stored with an Input | ADDED | Pass | `packages/inputs/src/server/enqueue.ts:28-45` |
| orchestrator: Chat list read | MODIFIED | Pass | `packages/orchestrator/src/server/list.ts:12-50`; `store/chat-repository.ts:200-209` |
| requests: Lists for the UI | MODIFIED | Pass | `packages/requests/src/server/reads.ts:105-177`; repo `listWaiting`/`listByItem` (one query per function) |
| shaping: Shaping progress | MODIFIED | Pass | `packages/shapings/src/domain/records.ts:130-141`; `server/commands.ts:151` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test: 198 of 198. The rows marked weak or partial prove less than the scenario says (W1 to W3, S1).
- [x] The project test command was run fresh in this step

All runs on `cbcb3d47`, in the worktree:

| Command | Exit | Result |
|---|---|---|
| `task check` | 0 | lint, Rust, Go and web build green; unit 9310 pass, 4 skip, 0 fail |
| `task e2e:playwright` | 0 | 209 passed |
| `task e2e:journeys:replay` | 0 | 206 passed, no model call |

- The 4 skipped tests are the opt-in smoke tests with real agents. `task test:os` was not run.
- A first Playwright call ended with exit 1 before any test ran, because its log folder did not exist yet. The run above is the only one that executed.

### UI

`J-*` = `tests/journeys/timeline-*.journey.ts`, `E-*` = `tests/e2e/timelines-*.e2e.ts`, `W/` = `tests/web/`. A check mark means that the assertions prove the THEN. In notes, W2 to W4 and S2 of the verifier are C2, W1, W3 and S2 here.

| Scenario | Test |
|---|---|
| **ui-timelines (56)** | |
| Change dialog opens | J-change "Change dialog / Change dialog opens" ✔ |
| Cost of the change | J-change "…/ Cost of the change" ✔ |
| Unknown change | J-change "…/ Unknown change" ✔ |
| Related items are grouped | J-change "…/ Related items are grouped" ✔ |
| Loop shows as new rows | J-change "…/ Loop shows as new rows" ✔; `W/timelines/change-rows.test.ts` |
| Abandoned change | `change-rows.test.ts` "Abandoned change" ✔ |
| Gate answer on its phase | J-change "…/ Gate answer on its phase" ✔ |
| Own answer is shown | `change-rows.test.ts` "Own answer is shown" ✔ |
| Unit line expands to its steps | J-change "Unit steps / …" ✔ |
| Steps stay with their build iteration | `unit-lines.test.ts` same name ✔ |
| Two personas review a unit | `unit-lines.test.ts` same name ✔ |
| Step opens its session | J-change "Unit step names / …" ✔ |
| Blocked unit is listed | `unit-lines.test.ts` same name ✔ |
| Remaining phases are muted | J-change "Expected steps / …" ✔ (muted styling not asserted) |
| No expected steps outside a running flow | `change-rows.test.ts` same name ✔ |
| Row without data | J-change "Row details / Row without data" ✔ |
| Expanded rows stay expanded | J-change "Row details / …" ✔ |
| Red unit step shows its output | J-change "Row detail content / …" ✔ |
| Merge conflict is the reason | `row-detail.test.ts` same name ✔ |
| Review row shows its findings | `row-detail.test.ts` same name ✔ |
| Earlier define row | J-change "Replaced documents / …" ✔ |
| Open question marks its row | J-change "Waiting requests on rows / …" ✔ |
| New step appears live | E-live same name ✔ |
| Session state follows live | E-live same name ✔ |
| Dependency merged while the dialog is open | E-live same name ✔ |
| Shaping progress appears live | E-live same name ✔ |
| No stream per dialog | E-live same name ✔ |
| Shaping dialog opens | J-shaping "Shaping dialog / Shaping dialog opens" ✔ |
| Outcome links the changes | J-shaping "…/ Outcome links the changes" ✔ (only the Outcome link is clicked) |
| Request-changes round is a new row | J-shaping "Shaping timeline / …" ✔ |
| Thread is read in the dialog | J-shaping "Shaping thread / …" ✔ (`Open chat` not clicked) |
| Session opens from the change | J-session "Session dialog / …" ✔ |
| Labels of sessions | `session-label.test.ts`; `timeline.service.test.ts:257` ✔ |
| Diff of an edited file | J-session "Session activity / …" ✔ |
| Activity arrives live | E-live same name ✔ |
| Markup in agent output | `E-render:24` ✔ |
| Older activity loads on request | J-session "Activity pages / …" ✔ |
| Burst larger than a page | `activity-pages.test.ts:18`; `activity-log.test.ts:37` (proves older rows offered) ✔ |
| Input states | J-session "Session Inputs / Input states" ✔ |
| Pause from the dialog | J-actions "Pause and resume a change / …" ✔ |
| Resume from the dialog | J-actions same requirement ✔ |
| Interrupt stops the turn | J-actions "Interrupt a change / …" ✔ |
| Interrupt without a running turn | `timeline-actions.test.ts:125`. **Weak:** no 409 |
| Main session is replaced | J-actions "New session of a change / …" ✔ |
| Missing main session is opened | `timeline-actions.test.ts:144` ✔ (fake sessions) |
| Shaping session after repeated failures | J-shaping "New session of a Shaping / …" ✔ |
| Shaping with a live session | `timeline-actions.test.ts:209`. **Weak:** stubbed, no 409, "no session opened" not asserted |
| Stop closes the subagent | J-actions "Stop a subagent / …" ✔ |
| Main session cannot be stopped | `timeline-actions.test.ts:274`. **Weak:** no 409 |
| Change closed meanwhile | E-remote same name ✔ |
| Old change link opens the dialog | J-actions "Timeline page links / …"; E-remote ✔ |
| Item of another project | E-remote same name ✔ |
| Malformed argument | E-remote same name ✔ (see S2) |
| Action updates in the same request | E-remote same name ✔ (stream reconnect not asserted directly) |
| Unknown item | E-remote same name ✔ |
| Small and large timeline | `E-request-count` same name; `timeline.service.test.ts:86` ✔ (e2e "small" is not 3 steps and 1 unit; the service test is) |
| **ui-shell-dialogs (12)** | |
| Related groups in fixed order | `tests/e2e/dialogs.e2e.ts:19` ✔ |
| Related row content | `dialogs.e2e.ts:28` ✔ (fixture kind only) |
| Row of a kind without a dialog | `dialogs.e2e.ts:152`. **Partial**, W4 |
| Unknown kind | `dialogs.e2e.ts:36` ✔ |
| Missing item | `dialogs.e2e.ts:43` ✔ |
| Development fixture kind | `dialogs.e2e.ts:13`; `binary.e2e.ts:55` ✔ |
| Kind with its own related panel | `reference-chips.e2e.ts:277` ✔ |
| Live kind reloads by itself | `dialogs.e2e.ts:141` ✔ |
| Version read without loading | `W/dialogs/item.service.test.ts:87` ✔ |
| Banner on change | `live.e2e.ts:75` ✔ |
| Item removed while open | `live.e2e.ts:85` ✔ |
| Reload clears the banner | `live.e2e.ts:95` ✔ |
| **ui-board (2)** | |
| Row opens the change dialog | `board-changes.journey.ts` "Board rows open dialogs / …" ✔ |
| Row opens the Shaping dialog | `board-shapings.journey.ts` same requirement ✔ |
| **user-journeys (7)** | |
| Seed does not operate the UI | `tests/repo/journeys.test.ts:127`. **Weak:** the checker does not look for clicks or input in hooks |
| Usage is seeded through the fixture | `journeys.test.ts` seedUsage and bad-seed cases. **Contradicts** the "refuses any other" clause, W2 |
| Settings data is seeded through the fixture | `journeys.test.ts:165`. **Weak:** name acceptance only |
| Waiting requests are seeded through the fixture | `journeys.test.ts:179`. **Weak:** `request.opened` not proven there |
| Chat is seeded through the fixture | `journeys.test.ts` chat case. **Weak:** name acceptance only |
| Clone progress is held by the fixture | `connections-projects.journey.ts:410-422` ✔ |
| Timelines are seeded through the fixture | `journeys.test.ts` seedTimeline case (name only); behaviour exercised by the `J-*` hooks and `W/dev-fixture/timeline-seed.test.ts` ✔ |
| **composition-root (2)** | |
| Timelines resolve | `W/composition/timelines.test.ts:74` ✔ |
| Forge token is redacted | `W/composition/sessions.test.ts:184` ✔ (does not cover the `compose.ts:287` wiring line) |

### Packages

`T` = `packages/session-pool/tests`, `SP` = `packages/session-pool/src`, `CT` = `packages/contracts/tests/events/catalog.test.ts`. In notes, W1 of the verifier is W2 here, and its S1 and S2 are S1.

| Scenario | Test |
|---|---|
| Edited file is stored with its diff | `T/server/activity-detail.test.ts:43` OK |
| Long output keeps its end | `activity-detail.test.ts:62` OK |
| Many diffs are bounded | `activity-detail.test.ts:71` OK |
| Older rows have no detail | `T/store/migrations.test.ts:82` OK |
| Secret in a command's output | `activity-detail.test.ts:89` OK |
| Secret known after the launch | `activity-detail.test.ts:211` OK |
| Secret in a message and a permission title | `activity-detail.test.ts:219` OK |
| Short values are left alone | `activity-detail.test.ts:240` OK |
| Queued signal does not restart the session | `T/server/interrupt.test.ts:110` OK |
| Milestone queued before the interrupt waits | `interrupt.test.ts:123` OK |
| Instruction during the ending turn | `interrupt.test.ts:137` + `T/acp/turns.test.ts:687` OK |
| New instruction ends the wait | `interrupt.test.ts:184` OK |
| Wait survives a restart | `interrupt.test.ts:206` OK |
| Replacement does not wait | `interrupt.test.ts:230` OK |
| Interrupt of an idle session starts no wait | `interrupt.test.ts:240` OK |
| Earlier wait is kept | `interrupt.test.ts:248` OK |
| Turn ended just before the interrupt | `interrupt.test.ts:259` OK |
| Unanswered steering request | `interrupt.test.ts:415` OK |
| Second Input of a wake hangs | `interrupt.test.ts:425` OK |
| Agent finishes as the cancel arrives | `acp/turns.test.ts:611` OK |
| Late steering answer | `turns.test.ts:625` OK |
| Late injected answer | `turns.test.ts:676` OK |
| Hung subagent does not hold the interrupt | `interrupt.test.ts:504` OK |
| Queue-only instruction wakes an idle session | `T/server/queued-events.test.ts:40` OK |
| Queue-only instruction reaches a running session | `queued-events.test.ts:47` OK |
| Milestone still waits for its decision | `queued-events.test.ts:59` OK |
| Input of an unknown session | `queued-events.test.ts:86` OK |
| Ensure reports what it did | `T/server/shaping-sessions.test.ts:43` **Weak (W1)** |
| One session is read | `T/server/reads.test.ts:53` OK |
| pi usage is read from its metadata | `acp/turns.test.ts:361`; `T/domain/usage-map.test.ts:5` OK |
| Agent process dies | `turns.test.ts:308` OK |
| Diff and output are mapped | `turns.test.ts:799` OK |
| Failed call reports no diff | `turns.test.ts:812` OK |
| Input reaches a running session at its next step | `tests/web/session-pool-acceptance.test.ts:123`; `T/server/inputs.test.ts:33` OK |
| Trigger is recorded with the Input | `inputs.test.ts:50` OK |
| Phase entry reaches the pool as a milestone | `tests/web/composition/milestones.test.ts:201` **Weak (S1)** |
| Repeated phase entry asks once | `milestones.test.ts:263` OK |
| Input without a trigger keeps the queue path | `milestones.test.ts:285` **Weak (S1)** |
| Pool refusal is the port's failure | `milestones.test.ts:394` + `packages/requests/tests/server/input-effect.test.ts:75-94` OK |
| Gate answer reaches the pool as a milestone | `milestones.test.ts:292` OK |
| Stuck answer reaches the pool as a milestone | `milestones.test.ts:328` OK |
| Secret variable is not logged | `T/server/assemble.test.ts:168` OK |
| Created and failed sessions publish events | `T/server/launch.test.ts:245` OK |
| Agent exits | `T/server/updates.test.ts:90` OK |
| Turn start and end publish the state | `updates.test.ts:31` OK |
| Interrupt stops subagents | `T/server/lifecycle.test.ts:83` **Partly weak (S1)** |
| Token is refused after close | `tests/web/mcp-route.test.ts:205` (401); `lifecycle.test.ts:107` OK |
| Held Input survives an interrupt | `acp/turns.test.ts:290` OK |
| Stopping a pending session | `lifecycle.test.ts:128` OK |
| Stopped session refuses Inputs | `lifecycle.test.ts:117` OK |
| Stop while the agent is starting | `T/server/silent-start.test.ts:82` "Stop ends the session as closed" + `T/acp/adapter.test.ts:377` OK |
| Dispose while the agent is starting | `silent-start.test.ts:141` "Dispose settles and keeps the session starting" OK |
| Pending session keeps its pack after a restart | `T/server/recovery.test.ts:311` OK |
| Restart delivers unread Inputs once | `recovery.test.ts:254`; `session-pool-acceptance.test.ts:160` OK |
| Failed resume keeps Inputs | `recovery.test.ts:322` OK |
| Successor stored before the starting session fails | `recovery.test.ts:366` OK |
| Starting session fails without a successor | `recovery.test.ts:396` OK |
| List does not touch the agent | `T/server/reads.test.ts:36` OK |
| Activity pages by sequence | `reads.test.ts:111` OK |
| Activity events are coalesced | `updates.test.ts:110` OK |
| Newest rows first page | `T/testing/repository-contract.ts:295` (in-memory and SQLite) OK |
| Detail is read by row | `reads.test.ts:93` OK |
| Milestone waits for the turn boundary | `T/server/milestones.test.ts:68` **Weak (S1)** |
| Flagged model is never changed | `milestones.test.ts:105` OK |
| Chat message never asks | `T/server/effort-batch.test.ts:186` OK |
| Chat trigger is delivered at once and decided at the step boundary | `effort-batch.test.ts:141` OK |
| Triggers of one step make one request | `effort-batch.test.ts:154` OK |
| Triggers during a running decision wait for the next boundary | `effort-batch.test.ts:166` OK |
| Milestone absorbs pending triggers | `milestones.test.ts:184` OK |
| Idle session decides at the first boundary of its turn | `effort-batch.test.ts:265` OK |
| Failed batch keeps the effort | `effort-batch.test.ts:281` OK (uses the error `unavailable`, not a timeout) |
| Subagent triggers are settled as kept | `effort-batch.test.ts:293` OK |
| Repeated trigger id makes no request | `effort-batch.test.ts:312` OK |
| Undecided trigger after a restart | `recovery.test.ts:476` **Weak (S1)** |
| Same effort sends nothing | `effort-batch.test.ts:380`; `milestones.test.ts:128` OK |
| Cache loss is measured | `milestones.test.ts:146` OK |
| Steering agent takes the Input at its next step | `acp/turns.test.ts:34` OK |
| Steering stays on after an injected answer | `turns.test.ts:110` OK |
| Idle answer starts a turn with the Input | `turns.test.ts:459` "a prompt-required answer starts a turn with the Input" OK |
| Idle answer during a running prompt holds the Input | `turns.test.ts:549` + loop "steering stays on after a … answer" OK |
| Agent-started turn is not prompted again | `turns.test.ts:131` OK |
| Agent-started turn on an idle session is delivered once | `turns.test.ts:532` "a started-new-turn answer after the prompt returned…" OK |
| Unknown steering answer holds Inputs | `turns.test.ts:151` OK |
| Steering error answer holds Inputs | `turns.test.ts:211` OK |
| Agent without steering gets the Input at the turn boundary | `turns.test.ts:171` OK |
| Recorded pi-acp exchange decodes | `T/acp/fixtures.test.ts:107` OK |
| Recorded exchange matches pi-acp | `crates/pi-acp/tests/steering.rs:450` `recorded_exchange_matches_pi_acp` OK |
| Turn end carries usage | `packages/contracts/tests/testing/agent-session.ts:80` (checks only the shape of usage) OK |
| Permission update | `packages/contracts/tests/ports/agent-session/fake.test.ts:123` OK |
| Tool call update carries its diff | `fake.test.ts:140` OK |
| Catalog is closed and complete | `CT:176` OK |
| Payloads carry their subjects | `CT` table `samples` + `:441` **Weak, compile-time (S2)** |
| Session activity event | `CT:374` OK |
| Handlers switch exhaustively | `CT:112-171,503` OK (typecheck) |
| Workflow outcome events | `CT:419` OK |
| Input and routing events | `CT:328` OK |
| Change lifecycle events | `CT:289` OK |
| Request round events | `CT:259` OK |
| Docs live signals | `CT:386` OK |
| Shaping lifecycle events | `CT:232` OK |
| Decider event with a tier move | `CT:408` OK |
| Project removed event | `CT:441` (shared sample only) **Weak (S2)** |
| Units changed event | `CT:446` OK |
| Chat message event | `CT:368` OK |
| Reviews changed event | `CT:456` OK |
| Scouts changed event | `CT:464` OK |
| Session state event | `CT:475` OK |
| Check stops the batch | `packages/inputs/tests/server/input-delivery.test.ts:81` OK |
| Caller's write commits with the Input | `packages/inputs/tests/server/input-queue.test.ts:103` OK |
| Two pages | `packages/orchestrator/tests/server/list.test.ts:22` OK |
| Routing in the list equals the routing log | `list.test.ts:49` OK |
| Bad cursor and limit | `list.test.ts:63` OK |
| Messages of one thread | `list.test.ts:69` OK |
| Waiting list in one query | `packages/requests/tests/server/reads.test.ts:87` OK |
| Requests of a change | `reads.test.ts:115` OK |
| One read for the dialog | `reads.test.ts:31` OK |
| Rows carry origin and answer | `reads.test.ts:142` OK |
| Own answer in a row | `reads.test.ts:160` OK |
| Progress during review | `packages/shapings/tests/server/commands.test.ts:457` OK |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions D1 to D13 match the code. Not verified: "a new session stays `pending`" of D13, which was only read, not observed.
- [ ] Contracts match, except for the unrecorded deviations of W4

Compared and matched:

- **`@livespec/contracts`:** `FileDiff`, `SessionUpdate` `tool-call`, `session.state-changed`, `ShapingStepEvent`
- **`changes`, `requests`, `orchestrator`, `inputs`:** `phaseEntryKey`, `RequestRow`, `listMessages`, `ChatStore.page`, `InputDelivery.deliver`, `InputQueue.enqueue`
- **`session-pool`:** `saveTrigger`, `ToolDetail`, `ToolSummary`, `toolDetail`, `toolSummary`, `lineDiff`, `ActivityRow`, `SessionView`, `SessionPool`, `SessionPoolDeps`, `SessionRecord`, `SessionRepository`, `StatePatch`, `SessionsTables`, `heldInputs`, `ensure`
- **`apps/web`:** the dialog shell, timeline, service, action and remote function entries, and the DI tokens
- **Migration:** `202701030001_sessions_detail_and_hold` sorts after every other migration in the tree
- **`apply.md` deviations:** all match the code

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean before this report was written

**Commit range**: `10f249ac..cbcb3d47` (108 commits, `main` at `7eec0e3a` included)

---

## Issues

### CRITICAL

- **C1. Some related rows show no kind or no state.** `Two-panel dialog layout` says "Each related row SHALL show the item kind, title and current state".
  - An item that the spec delta adds shows only its label, without a kind (`T/components/ReferenceItem.svelte`, last branch; `T/domain/spec-items.ts`).
  - Spec items show their operation in the label, but no state. A chat message source has an empty state (`T/domain/shaping-related.ts`, `sourceItem`).
  - **Fix:** show the kind on every spec item, and state in the delta that a spec item shows its operation in place of a state and that an item without a state shows none.
- **C2. `Seeding outside the agent` names a list that is not true.**
  - The requirement and the scenario "Usage is seeded through the fixture" limit the seed functions to eight, plus `releaseClone`. `tests/repo/journeys-check.ts` (`SEED_ALLOWED`) also accepts nine others, such as `seedBoard` and `seedAccounts`.
  - Journeys call `seedBoard` from the test body, while the text allows only a `beforeEach` hook.
  - Both are already so on `main`; this change edits the requirement and would write the wrong text again.
  - **Fix:** correct the text in the delta: refer to the repository check for the list, and allow seeding before the first user action of a journey.

### WARNING

- **W1. No test asserts the status 409** of a refused action, which three scenarios name ("Interrupt without a running turn", "Shaping with a live session", "Main session cannot be stopped"). The mapping exists (`T/remote/timelines.remote.ts:27`). Add the three cases to `tests/e2e/timelines-remote.e2e.ts`, and assert that no session is opened in the second.
- **W2. "Ensure reports what it did" does not prove its last step.** In `packages/session-pool/tests/server/shaping-sessions.test.ts` the replacement delay already answers `none`, before the source is read. `tests/web/composition/shaping-sessions.test.ts` has the same gap. Advance the clock past the delay before the last `ensure`.
- **W3. The shell's own row without a dialog is untested** (`D/components/RelatedRow.svelte`). "Row of a kind without a dialog" covers only the timeline's `RelatedItem.svelte`. Add a fixture row of an unregistered kind.
- **W4. Contract deviations missing in `apply.md`:** the activity counter of `TimelineStamps`; `seq` of a Shaping finding; the optional `ref` of a reference in a detail block; `agentSandbox` and `sessionScratch` of `UiAdapters`; the `acknowledge` step of `driveSession`; `redactSecrets` merging overlapping matches instead of replacing longest first. Record them; the code can stay.

### SUGGESTION

- **S1. Older tests prove less than their scenario:** `tests/web/composition/milestones.test.ts:201,285`, `packages/session-pool/tests/server/milestones.test.ts:68`, `recovery.test.ts:476`, `lifecycle.test.ts:83`, and "Project removed event" in `catalog.test.ts`. Strengthen them when these files are next changed.
- **S2. "Malformed argument":** `getActivity` takes no limit, so a limit of 1000 is refused as an unknown key. Reword the scenario.
- **S3. Untested in the browser:** unfolding an Input, `Open chat` and the thread's `Load older`. One Playwright case each.
- **S4. Subject of `session.state-changed`:** the type accepts both ids. `never` fields would enforce exactly one.

---

## Overall Decision

- [ ] PASS
- [ ] PASS_WITH_WARNINGS
- [x] FAIL: C1 and C2 are open

**Outcome**: `FAIL`

All tests are green. The failure is about two requirements whose text the implementation does not meet, one of them older than this change.

**Next step**: decide the wording for C1 and C2, then run `/opsx-apply` (iteration 2) for C1, C2 and W1 to W4, and `/opsx-verify` again.
