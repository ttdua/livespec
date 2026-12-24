# Verification Report

**Change**: `ui-timelines`
**Verified at**: `2026-12-24 21:12`
**Iteration**: `3`
**Verifier**: parent session (commands, adjudication) with two read-only `superspec.verifier` agents (code and test evidence)

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

```text
$ openspec validate ui-timelines
exit 0, one warning: "Row detail content" is longer than 500 characters (S3)
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 51 of 51

---

## 3. Requirement Evidence

- [ ] ADDED / MODIFIED: one fails, `Session labels` (C1); the others have implementation evidence
- [x] REMOVED: `Board row links` is gone
- RENAMED: not applicable

66 requirements. Status comes from reading the code. A C, W or S number names an issue below. The verifiers compared every MODIFIED block with the living spec: nothing is lost by accident.

Paths: `T/` = `apps/web/src/lib/features/timelines/`, `D/` = `apps/web/src/lib/features/dialogs/`, `C/` = `apps/web/src/lib/server/composition/`. In the packages table, `server/`, `domain/`, `acp/` and `store/` are in `packages/session-pool/src/`, other paths are under `packages/`. A bare file name lies in the folder named before it.

### UI

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| Change dialog | ADDED | Pass | `T/kinds.ts:9`; `T/domain/related.ts:112`; `T/components/ChangeMain.svelte:21`; `TimelineRelated.svelte:29,35` |
| Change related items | ADDED | Pass | `T/domain/related.ts:42,71,94`; `related-items.ts:35` |
| Change timeline rows | ADDED | Pass | `T/domain/change-rows.ts:13,63,138` |
| Phase row outcome | ADDED | Pass | `change-rows.ts:40` |
| Requests and change reviews on their phase | ADDED | Pass | `change-rows.ts:83,101`; `request-row.ts:39,49`; `review-row.ts:20` |
| Unit steps | ADDED | Pass | `unit-lines.ts:169`; `T/components/UnitLine.svelte` |
| Unit step names | ADDED | Pass | `unit-lines.ts:44,79,126`; `T/components/UnitStep.svelte` |
| Units without steps | ADDED | Pass | `unit-lines.ts:177`; `presentState` in the same file |
| Expected steps | ADDED | Pass | `T/domain/expected.ts:10`; `Timeline.svelte:20` |
| Row details | ADDED | Pass | `TimelineRow.svelte:27`; `DetailBlocks.svelte:45`; expected rows have no button |
| Row detail content | ADDED | Pass | `row-detail.ts:96,108,128`; `receipt-report.ts:27`; `shaping-row-detail.ts:58` (see S1) |
| Replaced documents | ADDED | Pass | `row-detail.ts:21`; `shaping-row-detail.ts:44` |
| Waiting requests on rows | ADDED | Pass | `request-row.ts:49,67`; `TimelineRow.svelte:46` |
| Timelines update live | ADDED | Pass | `timeline-stamps.ts:37,74`; `T/server/item-sources.ts`; `T/hooks/use-live-refresh.svelte.ts` |
| Shaping dialog | ADDED | Pass | `T/domain/shaping-related.ts:105`; `ShapingMain.svelte:33`; `bodies.ts:45` |
| Shaping timeline | ADDED | Pass | `shaping-rows.ts:53,86` |
| Shaping thread | ADDED | Pass | `T/server/session-reads.ts:99`; `ShapingThread.svelte:30,43` |
| Session dialog | ADDED | Pass | `T/domain/session-view.ts:20`; `SessionHeader.svelte:32`; `dialog-of.ts:7` |
| Session labels | ADDED | **Fail** | `session-label.ts:40` (C1) |
| Session activity | ADDED | Pass | `ActivityRow.svelte:33,40`; `ToolDetail.svelte:29` |
| Activity pages | ADDED | Pass | `session-reads.ts:20`; `activity-pages.ts:8`; `activity-log.ts` |
| Session Inputs | ADDED | Pass | `input-view.ts`; `InputItem.svelte:21`; `SessionInputs.svelte` |
| Pause and resume a change | ADDED | Pass | `actions.ts:13`; `timeline-actions.ts:69` |
| Interrupt a change | ADDED | Pass | `actions.ts:13`; `timeline-actions.ts:57` |
| New session of a change | ADDED | Pass | `timeline-actions.ts:69`; `action-view.ts:19` |
| New session of a Shaping | ADDED | Pass | `actions.ts:31`; `timeline-actions.ts:102` |
| Stop a subagent | ADDED | Pass | `actions.ts:46`; `timeline-actions.ts:129`; `SessionHeader.svelte:41` |
| Refused actions | ADDED | Pass | `T/domain/refusal.ts`; `use-timeline-actions.svelte.ts:37`; `timeline-actions.ts:144` |
| Timeline page links | ADDED | Pass | `T/server/item-page.ts:29`; `routes/projects/[project]/{changes/[change],shapings/[shaping]}/+page.svelte` |
| Timeline remote functions | ADDED | Pass | `timelines.remote.ts:33`; `T/schemas/timeline.schema.ts:14` |
| Timeline action functions | ADDED | Pass | `timelines.remote.ts:70,77` |
| Timeline request budget | ADDED | Pass | `timeline.service.ts:67,118,178`; `timeline-facts.ts:44,203` (per-main-session reads happen only on row expansion) |
| Two-panel dialog layout | MODIFIED | Pass | `D/components/RelatedRow.svelte:16`; `RelatedPanel.svelte:15,24`; `T/components/RelatedItem.svelte:46`; `spec-items.ts:47`; `shaping-related.ts:49` |
| Dialog kinds are registered | MODIFIED | Pass | `D/dialog-kind.ts:22,26`; `D/server/item-source.ts:8`; `DialogFrame.svelte:48,57` |
| Content changed banner | MODIFIED | Pass | `use-dialog-item.svelte.ts:52`; `DialogFrame.svelte:32` |
| Board rows open dialogs | ADDED | Pass | `BoardRow.svelte:12,23`; `board/domain/link-click.ts:10` |
| Board row links | REMOVED | Pass | Baseline behaviour is gone (see Evidence) |
| Seeding outside the agent | MODIFIED | Pass | `tests/repo/journeys-check.ts:5,15`; `tests/journeys/support/seed.ts` |
| Timelines wiring | ADDED | Pass | `C/wire-timelines.ts`; `C/wire.ts:865,871`; `C/compose.ts:394` |
| Session pool secrets and agent seam | ADDED | Pass | `C/compose.ts:290`; `C/wire-sessions.ts:130,189`; `src/dev/adapters-none.server.ts` |
| Test determinism guards | MODIFIED | Pass | `tests/repo/determinism-scan.ts:538`; `test-determinism.test.ts:567-662` (see W3) |

### Packages

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| Tool call detail | ADDED | Pass | `domain/tool-detail.ts:4-5,36-83`; `server/activity-log.ts:47-56`; `store/session-repository.ts:201-275` |
| Secrets are removed from activity | ADDED | Pass (see W5) | `server/activity-log.ts:12-70`; `server/session-secrets.ts`; `domain/redact.ts:17-103` |
| Waiting after an interrupt | ADDED | Pass | `server/interrupt.ts:79-137`; `domain/hold.ts:11-16`; `server/queued.ts:7-37`; `server/delivery.ts:13-25,62-70` |
| Scope of the wait | ADDED | Pass | `server/interrupt.ts:51-77,99-136,154-169`; `store/migrations.ts`; `server/reopen.ts:16-34` |
| Interrupt does not wait for the agent | ADDED | Pass | `server/interrupt.ts:154-165`; `acp/turns.ts:75-96,107-123,159-190` |
| Subagents stop in the background | ADDED | Pass | `server/interrupt.ts:17-44,139-145` |
| Inputs stored through the queue are delivered | ADDED | Pass | `server/queued-events.ts`; `server/pool.ts:74` |
| Shaping session ensure result | ADDED | Pass | `server/shaping-sessions.ts:201-240` |
| Session read | ADDED | Pass | `server/reads.ts:8-44`; `server/deps.ts:96-113` |
| Agent session updates over ACP | MODIFIED | Pass | `acp/v1/decode.ts` (`diffsOf`, `outputOf`); `acp/updates.ts:52-85`; `acp/turns.ts:178` |
| Input delivery through the pool | MODIFIED | Pass | `server/enqueue.ts:9-45`; `apps/web/.../changes-adapters.ts:56-70`; `requests-adapters.ts:95-110` |
| Secrets stay out of logs | MODIFIED | Pass (see W6) | `server/activity-log.ts:45-53`; new logs in `server/interrupt.ts:17-44` and `server/watch.ts` carry ids, codes and error names |
| Session lifecycle states and events | MODIFIED | Pass | `server/state.ts`; `server/events.ts:28-46`; `open.ts`, `reopen.ts`, `queued.ts:24-28`, `interrupt.ts:99-108`, `effort-apply.ts:42` |
| Interrupt and stop | MODIFIED | Pass | `server/interrupt.ts:154-169`; `server/lifecycle.ts`; `acp/turns.ts:146-150` |
| Resume after restart | MODIFIED | Pass | `server/recovery.ts:50-97,134-137,187-198`; `server/queued.ts:34-38` |
| Session list reads | MODIFIED | Pass | `server/reads.ts:46-68`; `store/session-repository.ts:254-275`; `server/events.ts:77-104`; `domain/activity.ts:34` |
| Effort changes at milestones | MODIFIED | Pass | `server/delivery.ts:28-47,56-74`; `server/milestones.ts:15,67`; `server/effort-batch.ts:89`; `server/effort-apply.ts` |
| Turns and steering | MODIFIED | Pass | `acp/turns.ts:107-143,159-190`; `acp/v1/connection.ts:129-139` |
| Agent session updates (domain-contracts) | MODIFIED | Pass | `contracts/src/ports/agent-session/port.ts:69-86` |
| Domain event catalog | MODIFIED | Pass | `contracts/src/events/catalog.ts:28-34,174-177,242` |
| Delivery can be stopped between Inputs | ADDED | Pass | `inputs/src/server/deliver.ts:65-70` |
| Writes stored with an Input | ADDED | Pass | `inputs/src/server/enqueue.ts:28-55` |
| Chat list read | MODIFIED | Pass | `orchestrator/src/server/list.ts:15-44`; `store/chat-repository.ts:200-208` |
| Lists for the UI | MODIFIED | Pass | `requests/src/server/reads.ts:134-177` |
| Shaping progress | MODIFIED | Pass | `shapings/src/domain/records.ts:130-141`; `shapings/src/server/commands.ts:154-163` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test: 220 of 220. Rows marked weak or partial prove less than the scenario says.
- [x] The project test command was run fresh in this step

All runs on `3a9f2863`, in the worktree. The next commit, `1bb88684`, changes only `apply.md` and `plan.md`; it landed while the technical checks ran.

| Command | Exit | Result |
|---|---|---|
| `task check` | 0 | lint, Rust, Go and web build green; unit 10,179 pass, 4 skip, 0 fail |
| `task e2e:technical:replay` | 0 | 213 passed |
| `task e2e:journeys:replay` | 0 | 206 passed |

- The 4 skipped tests are the opt-in smoke tests with real agents. `task test:os` was not run.

### UI

`JC`, `JS`, `JN`, `JA` = `tests/journeys/timeline-{change,shaping,session,actions}.journey.ts`; `EL`, `ER`, `EX`, `EQ`, `ED` = `tests/e2e/{timelines-live,timelines-remote,timelines-render,timelines-request-count,dialogs}.check.ts`; `W/` = `tests/web/timelines/`; `TD` = `tests/repo/test-determinism.test.ts`.

| Scenario | Test |
|---|---|
| Change dialog opens | `JC` same name. Proven |
| Cost of the change | `JC`. Proven |
| Unknown change | `JC`. Proven |
| Related items are grouped | `JC`. Proven |
| Loop shows as new rows | `JC`; `W/change-rows`. Proven |
| Abandoned change | `W/change-rows`. Proven |
| Cancelled review round | `W/change-rows` "change reviews nest…"; `W/unit-lines` "a cancelled review of a unit is no result". Proven |
| Gate answer on its phase | `JC`. Proven |
| Own answer is shown | `W/change-rows`. Proven |
| Unit line expands to its steps | `JC`; `W/unit-lines`. Proven |
| Steps stay with their build iteration | `W/unit-lines`. Proven |
| Two personas review a unit | `W/unit-lines`. Proven |
| Step opens its session | `JC`. Proven |
| Blocked unit is listed | `W/unit-lines`. Proven |
| Remaining phases are muted | `JC`. Proven for order and `expected`; styling not asserted |
| No expected steps outside a running flow | `W/change-rows`. Proven |
| Row without data | `JC`. Proven |
| Expanded rows stay expanded | `JC`. Proven |
| Red unit step shows its output | `JC`; `W/row-detail`. Proven |
| Merge conflict is the reason | `W/row-detail`. Proven |
| Review row shows its findings | `W/row-detail`. Proven |
| Notes of a changes request | `W/row-detail` "a review reports the notes of the changes request that closed it". Proven |
| Earlier define row | `JC`; `W/row-detail`. Proven |
| Open question marks its row | `JC`; `W/change-rows`. Proven |
| New step appears live | `EL`. Proven |
| Session state follows live | `EL`. Proven |
| Dependency merged while the dialog is open | `EL`. Proven (`done` is the merged status) |
| Shaping progress appears live | `EL`. Proven |
| No stream per dialog | `EL`. Proven |
| Shaping dialog opens | `JS`. Proven |
| Outcome links the changes | `JS`. Proven |
| Request-changes round is a new row | `JS`. Proven |
| Thread is read in the dialog | `JS`. Proven |
| Session opens from the change | `JN`. Proven |
| Labels of sessions | `W/session-label`; `W/timeline.service`. Proven for first sessions; successor scout untested (C1) |
| Diff of an edited file | `JN`. Proven |
| Activity arrives live | `EL`. Proven |
| Markup in agent output | `EX`. Proven |
| Older activity loads on request | `JN`. Proven |
| Burst larger than a page | `W/activity-pages`, `W/activity-log`. Proven |
| Input states | `JN`. Proven |
| Pause from the dialog | `JA`. Proven |
| Resume from the dialog | `JA`. Proven |
| Interrupt stops the turn | `JA`. Proven |
| Interrupt without a running turn | `W/timeline-actions`; `ER`. Proven |
| Main session is replaced | `JA`. Proven |
| Missing main session is opened | `W/timeline-actions`. Proven |
| Shaping session after repeated failures | `JS`. Proven |
| Shaping with a live session | `W/timeline-actions`; `ER`. Proven |
| Stop closes the subagent | `JA`. Proven |
| Main session cannot be stopped | `W/timeline-actions`; `ER`. Proven |
| Change closed meanwhile | `ER`. Proven |
| Old change link opens the dialog | `JA`; `ER`. Proven |
| Item of another project | `ER`. Proven |
| Malformed argument | `ER`. Proven |
| Action updates in the same request | `ER`. Proven |
| Unknown item | `ER`; `W/timeline-actions`. Proven |
| Small and large timeline | `EQ`; `W/timeline.service` (module reads). Proven |
| Related groups in fixed order | `ED` "related groups in fixed order". Proven |
| Related row content | `ED` "related row content". Proven |
| Row of a kind without a dialog | `ED`, same name plus "…the shell's own row". Proven |
| Spec item without a living version | `ED`. Proven |
| Living spec item as a source | `ED`; `W/related`. Proven |
| Unknown kind | `ED` "unknown kind". Proven |
| Missing item | `ED` "missing item". Proven |
| Development fixture kind | `ED` "fixture kind on the dev server"; `tests/e2e/binary.check.ts` "built binary has no fixture kind". Proven |
| Kind with its own related panel | `tests/e2e/reference-chips.check.ts`, same name. Proven |
| Live kind reloads by itself | `ED`. Proven |
| Version read without loading | `tests/web/dialogs/item.service.test.ts`, same name. Proven |
| Banner on change | `tests/e2e/live.check.ts` "banner on change". Proven |
| Item removed while open | `live.check.ts` "item removed while open". Proven |
| Reload clears the banner | `live.check.ts` "reload clears the banner". Proven |
| Row opens the change dialog | `tests/journeys/board-changes.journey.ts`. Proven |
| Row opens the Shaping dialog | `tests/journeys/board-shapings.journey.ts`. Proven |
| Seed does not operate the UI | `tests/repo/journeys.test.ts` "journeys name living scenarios once…". Weak (W2) |
| Usage is seeded through the fixture | `journeys.test.ts` "checker accepts… seedUsage" and "rejects… other fixture functions". Proves the allowlist |
| Settings data is seeded through the fixture | `journeys.test.ts` "checker accepts… seedSettings". Proves the allowlist only |
| Waiting requests are seeded through the fixture | `journeys.test.ts` "checker accepts… seedWaitingRequest". Proves the allowlist only |
| Chat is seeded through the fixture | `journeys.test.ts`, same name prefix. Proves the allowlist only |
| Clone progress is held by the fixture | `tests/journeys/connections-projects.journey.ts` (`releaseClone`, lines 411-416). Proven |
| Timelines are seeded through the fixture | `journeys.test.ts:343`. Weak (W2) |
| New meaning-carrying timer is refused | `TD` "flags a fake that ends a turn with setTimeout"; R1. Proven |
| Navigation outside openPage is refused | `TD` `bareNavigations`; R11. Proven |
| Write then exec is refused | `TD` `writeThenExec`; R3. Proven |
| Own web build in a test is refused | `TD` `ownWebBuilds`; R7. Proven |
| Freed port is refused | `TD` `freedPortCalls`; R2. Proven |
| Unexplained timeout raise is refused | `TD` `timeoutOverrides`; R4. Proven |
| Stale baseline entry is refused | `TD` "names a stale entry"; R4. Proven |
| Fixture modes run at the default timeout | `TD` R4. Proven |
| Wall-clock deadline in a timeout test is refused | `TD` "flags a numeric deadline with a timeout assertion"; R6. Proven |
| Injected deadline is accepted | `TD` "accepts an injected ManualTimers". Proven |
| Deadline through a helper is refused | `TD` "flags the deadline whatever outcome the test asserts". Proven |
| Deadline through a helper is accepted with manual timers | `TD` "accepts a test case that injects ManualTimers". Proven |
| Timeout-only test is allowed with a reason | `TD` `reconcile` tests; R6. Proven |
| Nested task that may rebuild is refused | `TD` `nestedWebBuilds`; R7. Proven |
| Stale build stops the nested task | `tests/repo/prepared-build.test.ts` "a stale build is refused without running the task". Proven |
| Timer in a test helper outside the usual folders is refused | `TD` R1 (loads `packages/*/tests/**`) with `meaningTimers`. Proven |
| Guard pattern without files is refused | `tests/repo/helpers.test.ts` "rejects when one pattern matches nothing". Proven |
| Readiness check before hydration is refused | `TD` `earlyReadyChecks`; R13. Proven (see W3) |
| Timelines resolve | `tests/web/composition/timelines.test.ts`, same name. Proven (read by the parent) |
| Forge token is redacted | `tests/web/composition/sessions.test.ts`, same name. Proven for the wiring of the pool; the line in `compose.ts` that supplies the app's secrets is not covered (read by the parent) |

### Packages

`SP` = `packages/session-pool/tests`, `C` = `packages/contracts/tests`, `W` = `tests/web`.

| Scenario | Test |
|---|---|
| Edited file is stored with its diff | `SP/server/activity-detail.test.ts`: same name |
| Long output keeps its end | `SP/server/activity-detail.test.ts`: same name |
| Many diffs are bounded | `SP/server/activity-detail.test.ts`: same name |
| Older rows have no detail | `SP/store/migrations.test.ts`: same name |
| Secret in a command's output | `SP/server/activity-detail.test.ts`: same name |
| Secret known after the launch | `SP/server/activity-detail.test.ts`: same name |
| Secret in a message and a permission title | `SP/server/activity-detail.test.ts`: same name |
| Short values are left alone | `SP/server/activity-detail.test.ts`: same name |
| Queued signal does not restart the session | `SP/server/interrupt.test.ts`: same name |
| Milestone queued before the interrupt waits | `SP/server/interrupt.test.ts`: same name |
| Instruction during the ending turn | `SP/server/interrupt.test.ts` and `SP/acp/turns.test.ts`: same name |
| New instruction ends the wait | `SP/server/interrupt.test.ts`: same name |
| Wait survives a restart | `SP/server/interrupt.test.ts`: same name |
| Replacement does not wait | `SP/server/interrupt.test.ts`: same name |
| Interrupt of an idle session starts no wait | `SP/server/interrupt.test.ts`: same name |
| Earlier wait is kept | `SP/server/interrupt.test.ts`: same name |
| Turn ended just before the interrupt | `SP/server/interrupt.test.ts`: same name |
| Unanswered steering request | `SP/server/interrupt.test.ts`: same name |
| Second Input of a wake hangs | `SP/server/interrupt.test.ts`: same name |
| Agent finishes as the cancel arrives | `SP/acp/turns.test.ts`: same name |
| Late steering answer | `SP/acp/turns.test.ts`: same name |
| Late injected answer | `SP/acp/turns.test.ts`: same name |
| Hung subagent does not hold the interrupt | `SP/server/interrupt.test.ts`: same name |
| Queue-only instruction wakes an idle session | `SP/server/queued-events.test.ts`: same name |
| Queue-only instruction reaches a running session | `SP/server/queued-events.test.ts`: same name |
| Milestone still waits for its decision | `SP/server/queued-events.test.ts`: same name |
| Input of an unknown session | `SP/server/queued-events.test.ts`: same name |
| Ensure reports what it did | `SP/server/shaping-sessions.test.ts`: same name |
| One session is read | `SP/server/reads.test.ts`: same name |
| pi usage is read from its metadata | `SP/acp/turns.test.ts`: same name; `SP/domain/usage-map.test.ts` |
| Agent process dies | `SP/acp/turns.test.ts`: same name |
| Diff and output are mapped | `SP/acp/turns.test.ts`: same name |
| Failed call reports no diff | `SP/acp/turns.test.ts`: same name |
| Input reaches a running session at its next step | `SP/server/inputs.test.ts`: same name |
| Trigger is recorded with the Input | `SP/server/inputs.test.ts`: same name |
| Phase entry reaches the pool as a milestone | `W/composition/milestones.test.ts`: same name (partial, W6) |
| Repeated phase entry asks once | `W/composition/milestones.test.ts`: same name |
| Input without a trigger keeps the queue path | `W/composition/milestones.test.ts`: same name (partial, W6) |
| Pool refusal is the port's failure | `W/composition/milestones.test.ts`: same name; log in `packages/requests/tests/server/input-effect.test.ts` |
| Gate answer reaches the pool as a milestone | `W/composition/milestones.test.ts`: same name |
| Stuck answer reaches the pool as a milestone | `W/composition/milestones.test.ts`: same name |
| Secret variable is not logged | `SP/server/assemble.test.ts`: same name (weak, W6) |
| Created and failed sessions publish events | `SP/server/launch.test.ts`: same name (partial, W6) |
| Agent exits | `SP/server/updates.test.ts`: same name |
| Turn start and end publish the state | `SP/server/updates.test.ts`: same name |
| Interrupt stops subagents | `SP/server/lifecycle.test.ts`: same name |
| Token is refused after close | `W/mcp-route.test.ts` (asserts 401) and `SP/server/lifecycle.test.ts`: same name |
| Held Input survives an interrupt | `SP/acp/turns.test.ts`: same name |
| Stopping a pending session | `SP/server/lifecycle.test.ts`: same name |
| Stopped session refuses Inputs | `SP/server/lifecycle.test.ts`: same name |
| Stop while the agent is starting | `SP/server/silent-start.test.ts`: "Stop ends the session as closed" (created) |
| Dispose while the agent is starting | `SP/server/silent-start.test.ts`: "Dispose settles and keeps the session starting" |
| Pending session keeps its pack after a restart | `SP/server/recovery.test.ts`: same name |
| Restart delivers unread Inputs once | `SP/server/recovery.test.ts`: same name |
| Failed resume keeps Inputs | `SP/server/recovery.test.ts`: same name |
| Successor stored before the starting session fails | `SP/server/recovery.test.ts`: same name |
| Starting session fails without a successor | `SP/server/recovery.test.ts`: same name |
| List does not touch the agent | `SP/server/reads.test.ts`: same name |
| Activity pages by sequence | `SP/server/reads.test.ts`: same name |
| Activity events are coalesced | `SP/server/updates.test.ts`: same name |
| Newest rows first page | `SP/testing/repository-contract.ts`: same name |
| Detail is read by row | `SP/server/reads.test.ts`: same name |
| Milestone waits for the turn boundary | `SP/server/milestones.test.ts`: same name |
| Flagged model is never changed | `SP/server/milestones.test.ts`: same name |
| Chat message never asks | `SP/server/effort-batch.test.ts`, `milestones.test.ts`: same name |
| Chat trigger is delivered at once and decided at the step boundary | `SP/server/effort-batch.test.ts`: same name |
| Triggers of one step make one request | `SP/server/effort-batch.test.ts`: same name |
| Triggers during a running decision wait for the next boundary | `SP/server/effort-batch.test.ts`: same name |
| Milestone absorbs pending triggers | `SP/server/milestones.test.ts`: same name |
| Idle session decides at the first boundary of its turn | `SP/server/effort-batch.test.ts`: same name |
| Failed batch keeps the effort | `SP/server/effort-batch.test.ts`: same name |
| Subagent triggers are settled as kept | `SP/server/effort-batch.test.ts`: same name |
| Repeated trigger id makes no request | `SP/server/effort-batch.test.ts`: same name |
| Undecided trigger after a restart | `SP/server/recovery.test.ts`: same name |
| Same effort sends nothing | `SP/server/effort-batch.test.ts`, `milestones.test.ts`: same name |
| Cache loss is measured | `SP/server/milestones.test.ts`: same name |
| Steering agent takes the Input at its next step | `SP/acp/turns.test.ts`: same name |
| Steering stays on after an injected answer | `SP/acp/turns.test.ts`: same name |
| Idle answer starts a turn with the Input | `SP/acp/turns.test.ts`: "a prompt-required answer starts a turn with the Input" |
| Idle answer during a running prompt holds the Input | `SP/acp/turns.test.ts`: "a prompt-required answer during a running prompt holds the Input"; "steering stays on after a … answer" |
| Agent-started turn is not prompted again | `SP/acp/turns.test.ts`: same name |
| Agent-started turn on an idle session is delivered once | `SP/acp/turns.test.ts`: "a started-new-turn answer after the prompt returned warns and starts no turn"; "steering stays on after a … answer" |
| Unknown steering answer holds Inputs | `SP/acp/turns.test.ts`: same name |
| Steering error answer holds Inputs | `SP/acp/turns.test.ts`: same name |
| Agent without steering gets the Input at the turn boundary | `SP/acp/turns.test.ts`: same name |
| Recorded pi-acp exchange decodes | `SP/acp/fixtures.test.ts`: same name |
| Recorded exchange matches pi-acp | `crates/pi-acp/tests/steering.rs`: `recorded_exchange_matches_pi_acp` |
| Turn end carries usage | `C/testing/agent-session.ts`: "delivery to a running session steers without a second turn" |
| Permission update | `C/ports/agent-session/fake.test.ts`: same name |
| Tool call update carries its diff | `C/ports/agent-session/fake.test.ts`: same name |
| Catalog is closed and complete | `C/events/catalog.test.ts`: same name |
| Payloads carry their subjects | `C/events/catalog.test.ts`: typed `samples`, "one payload sample per type builds an event of that type" (type-level) |
| Session activity event | `C/events/catalog.test.ts`: same name |
| Handlers switch exhaustively | `C/events/catalog.test.ts`: "switch handles listed types" with `assertNever` (lint/typecheck) |
| Workflow outcome events | `C/events/catalog.test.ts`: "workflow outcome events" |
| Input and routing events | `C/events/catalog.test.ts`: same name |
| Change lifecycle events | `C/events/catalog.test.ts`: same name |
| Request round events | `C/events/catalog.test.ts`: same name |
| Docs live signals | `C/events/catalog.test.ts`: same name |
| Shaping lifecycle events | `C/events/catalog.test.ts`: same name |
| Decider event with a tier move | `C/events/catalog.test.ts`: "decider.decided carries an optional tier" |
| Project removed event | `C/events/catalog.test.ts`: `project.removed` sample, "one payload sample per type…" (type-level) |
| Units changed event | `C/events/catalog.test.ts`: same name |
| Chat message event | `C/events/catalog.test.ts`: same name |
| Reviews changed event | `C/events/catalog.test.ts`: "reviews.changed carries changeId and version" |
| Scouts changed event | `C/events/catalog.test.ts`: same name |
| Session state event | `C/events/catalog.test.ts`: same name |
| Check stops the batch | `packages/inputs/tests/server/input-delivery.test.ts`: same name |
| Caller's write commits with the Input | `packages/inputs/tests/server/input-queue.test.ts`: same name |
| Two pages | `packages/orchestrator/tests/server/list.test.ts`: same name |
| Routing in the list equals the routing log | `packages/orchestrator/tests/server/list.test.ts`: same name |
| Bad cursor and limit | `packages/orchestrator/tests/server/list.test.ts`: same name |
| Messages of one thread | `packages/orchestrator/tests/server/list.test.ts`: same name |
| Waiting list in one query | `packages/requests/tests/server/reads.test.ts`: "listWaiting returns the open requests oldest first in one read" |
| Requests of a change | same file: "listByItem lists a change with its units, or a unit alone, in one read each" |
| One read for the dialog | same file: "one resolver call over the distinct references, claims with support" |
| Rows carry origin and answer | same file: same name |
| Own answer in a row | same file: same name |
| Progress during review | `packages/shapings/tests/server/commands.test.ts`: "progress during review" |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions D1 to D13 match the code, except the scout label of D7 (C1) and the command names of D10 (W4). Of D13, the session cleanup and "no enabled model" were not read.
- [ ] Contracts match, except `redactSecrets` (W7) and old texts in `plan.md` (S2)

Compared and matched: the contracts of `contracts`, `changes`, `requests`, `orchestrator`, `inputs` and `session-pool`, the web contracts, and the deviations in `apply.md`. The bodies of the fixture functions were not read. `202701040002_sessions_detail_and_hold` sorts after every other migration.

Two public deviations wait for the owner: `resting` in `session.state-changed`, and `SessionPoolDeps.paths`.

---

## 6. Clean Tree and Commit Range

- [x] Working tree was clean before this report was written

**Commit range**: `9c0ff98b..1bb88684` (127 commits, linear on `origin/main` `b16474c6`)

---

## Issues

### CRITICAL

- **C1. A scout that replaces another one after a restart is labelled only `scout`.** `Session labels` says a scout's role is followed by the first line of its task.
  - `T/domain/session-label.ts` finds the survey by the session's id. The successor has a new id and the same `taskId` (`packages/session-pool/src/server/reopen.ts`); the survey keeps the first id.
  - Reproduced by calling `sessionLabel` for both sessions of one task: `scout · Survey the rate limiter` and `scout`.
  - **Fix:** find the survey by `taskId`, with a test for the successor.

### WARNING

- **W1. Three sentences have no browser test:** `Waits for your message` in the session dialog, an Input unfolding to its full text, and the path and line counts of a folded tool call. Add one assertion each.
- **W2. The seeding scenarios are proved mostly by the list of allowed functions** (`tests/repo/journeys.test.ts`). For `seedTimeline`, name `timeline-seed.test.ts` and the journeys in `plan.md`. The rest is older than this change and needs an issue.
- **W3. The guard R13 misses a navigation inside a closed block**, which its requirement covers by its wording. Name the limit in the spec.
- **W4. D10 names commands that do not exist.** The code has one `runTimelineAction`, as the contracts say. Correct D10.
- **W5. A secret split over two message rows stays readable** when another row, such as a permission, comes between its parts. Each row is checked as a whole, so the requirement is met. Add it to #347.
- **W6. Weak assertions in `session-pool` tests:** "Secret variable is not logged" uses values under 8 characters and reads no activity row; "Phase entry reaches the pool as a milestone", "Input without a trigger keeps the queue path" and "Created and failed sessions publish events" each leave one part of their THEN out.
- **W7. The contract of `redactSecrets` in `plan.md` is out of date:** the 8 character rule is in `secretForms`. Correct it.

### SUGGESTION

- **S1.** Say in "Row detail content" that an amended unit contract reads as replaced.
- **S2.** Correct old texts in `plan.md` and `design.md`: the signature of `changeRows`, the timer of `createMutationCover`, the activity maximum of 100, the newest migration, and the mapping of five scenarios.
- **S3.** Split "Row detail content", so the strict validation passes.
- **S4.** Paths with `.` or empty segments are not matched with a secret path; tracked in #347.
- **S5.** A Shaping review closed by a changes request shows `livespec` as its actor, although the user acted.
- **S6.** Unfinished tool calls keep their diffs in memory until the session ends.

---

## Overall Decision

- [ ] PASS
- [ ] PASS_WITH_WARNINGS
- [x] FAIL: C1 is open

**Outcome**: `FAIL`

**Next step**: `/opsx-apply` (iteration 4) for C1, W1, W3, W4, W6, W7 and S1 to S3, then `/opsx-verify` again.
