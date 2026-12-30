# Verification Report

**Change**: `work-follows-role`
**Verified at**: `2026-12-30 11:00`
**Iteration**: `1`
**Verifier**: `superspec.verifier` (evidence for checks 3 to 5, in one pass over contracts and decisions and three passes over requirements and scenarios). The parent ran checks 1, 2 and 6 and all test suites, looked at every item reported as partial, and checked by script that every requirement and scenario is listed and that every cited file and line exists.

---

## 1. Structural Validation (`openspec validate work-follows-role`)

- [x] The command passes for this change

**Result**:

```text
Change 'work-follows-role' is valid
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 41 of 41

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: 44 of 44 have implementation evidence (11 ADDED, 33 MODIFIED)
- REMOVED, RENAMED: `Not applicable`, there are none

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| Role holder (session-pool) | ADDED | Pass | `packages/session-pool/src/server/role-holders.ts:20-25`, `packages/session-pool/src/server/role-holders.ts:42-43`, `packages/session-pool/src/server/role-holders.ts:63`, `packages/session-pool/src/server/open.ts:23-26`, `packages/session-pool/src/store/session-repository.ts:189-197` |
| Role holder reads (session-pool) | ADDED | Pass | `packages/session-pool/src/server/role-holders.ts:57-68`, `packages/session-pool/src/server/reads.ts:16-17`, `packages/session-pool/src/server/reads.ts:26-30` |
| Inputs follow the role (session-pool) | ADDED | Pass | `packages/session-pool/src/server/gather.ts:34-50`, `packages/session-pool/src/server/gather.ts:52-65`, `packages/session-pool/src/server/gather.ts:41`, `packages/session-pool/src/server/delivery.ts:21-25`, `packages/session-pool/src/server/delivery.ts:64-69`, `packages/session-pool/src/server/wake.ts:17-20`, `packages/session-pool/src/server/recovery.ts:175`, `packages/inputs/src/store/input-repository.ts:233` |
| Inputs that do not follow at once (session-pool) | ADDED | Pass | `packages/session-pool/src/server/gather.ts:9`, `packages/session-pool/src/server/gather.ts:15-19`, `packages/session-pool/src/server/gather.ts:55-58` |
| No session for closed work (session-pool) | ADDED | Pass | `packages/session-pool/src/server/open-work.ts:10-24`, `packages/session-pool/src/server/open.ts:49-50`, `packages/session-pool/src/server/replace.ts:96-99`, `packages/session-pool/src/server/launch.ts:278-280`, `apps/web/src/lib/server/composition/open-work.ts:9-33`, `packages/session-pool/src/server/deps.ts:252` |
| Stored sessions of closed work (session-pool) | ADDED | Pass | `packages/session-pool/src/server/recovery.ts:160-168`, `packages/session-pool/src/server/recovery.ts:177`, `packages/session-pool/src/server/launch.ts:278-280` |
| Agent start limit (session-pool) | ADDED | Pass | `packages/session-pool/src/server/opening.ts:15`, `packages/session-pool/src/server/opening.ts:22-31`, `packages/session-pool/src/server/opening.ts:52-80`, `packages/session-pool/src/server/opening.ts:36-48`, `packages/session-pool/src/server/opening.ts:69-74`, `packages/session-pool/src/server/launch.ts:164-169`, `packages/session-pool/src/server/launch.ts:236-252`, `packages/session-pool/src/server/recovery.ts:94-102`, `packages/session-pool/src/server/ending.ts:20-21` |
| Agents that finish starting (session-pool) | ADDED | Pass | `packages/session-pool/src/server/opening.ts:27`, `packages/session-pool/src/server/opening.ts:31`, `packages/session-pool/src/server/opening.ts:36-48`, `packages/session-pool/src/server/opening.ts:63-66`, `packages/session-pool/src/server/opening.ts:79-81` |
| Opening a session (session-pool) | MODIFIED | Pass | `packages/session-pool/src/server/open.ts:29-34`, `packages/session-pool/src/server/open.ts:40-82`, `packages/session-pool/src/server/open.ts:43`, `packages/session-pool/src/server/open.ts:47`, `packages/session-pool/src/server/open.ts:59`, `packages/session-pool/src/server/open.ts:70`, `packages/session-pool/src/server/role-holders.ts:47-52` |
| Interrupt and stop (session-pool) | MODIFIED | Pass | `packages/session-pool/src/server/lifecycle.ts:9`, `packages/session-pool/src/server/lifecycle.ts:44-62`, `packages/session-pool/src/server/lifecycle.ts:29-35`, `packages/session-pool/src/server/lifecycle.ts:65-82`, `packages/session-pool/src/server/interrupt.ts:17-24`, `packages/session-pool/src/server/interrupt.ts:154-170` |
| Main sessions for changes (session-pool) | MODIFIED | Pass | `packages/session-pool/src/server/main-sessions.ts:73-87`, `packages/session-pool/src/server/main-sessions.ts:118-128`, `packages/session-pool/src/server/replace.ts:26-34`, `packages/session-pool/src/server/replace.ts:55-68`, `packages/session-pool/src/server/replace.ts:94-110`, `packages/session-pool/src/server/replace.ts:118-122`, `packages/session-pool/src/server/reopen.ts:13-40` |
| Resume after restart (session-pool) | MODIFIED | Pass | `packages/session-pool/src/server/recovery.ts:160-177`, `packages/session-pool/src/server/recovery.ts:94-108`, `packages/session-pool/src/server/recovery.ts:149-152`, `packages/session-pool/src/server/recovery.ts:98-101`, `packages/session-pool/src/server/pool.ts:142-159`, `tests/web/composition/sessions.test.ts:306` |
| Continue after a cut turn (session-pool) | MODIFIED | Pass | `packages/session-pool/src/server/cut-turn.ts:5`, `packages/session-pool/src/server/cut-turn.ts:13-30`, `packages/session-pool/src/server/cut-turn.ts:15-16`, `packages/session-pool/src/server/cut-turn.ts:17-18`, `packages/session-pool/src/server/recovery.ts:104-106` |
| Shaping session source (session-pool) | MODIFIED | Pass | `packages/session-pool/src/server/shaping-sessions.ts:36-48`, `packages/session-pool/src/server/shaping-sessions.ts:233-234` |
| Ensuring a Shaping session (session-pool) | MODIFIED | Pass | `packages/session-pool/src/server/shaping-sessions.ts:186-202`, `packages/session-pool/src/server/shaping-sessions.ts:210-217`, `packages/session-pool/src/server/shaping-sessions.ts:219-241`, `packages/session-pool/src/server/shaping-sessions.ts:225-229`, `packages/session-pool/src/server/shaping-sessions.ts:248-250` |
| Shaping session context (session-pool) | MODIFIED | Pass | `packages/session-pool/src/server/shaping-sessions.ts:101-112`, `packages/session-pool/src/server/shaping-sessions.ts:114-150`, `packages/session-pool/src/server/shaping-sessions.ts:123`, `packages/session-pool/src/server/shaping-sessions.ts:129-134`, `packages/session-pool/src/server/shaping-sessions.ts:149` |
| Scope of the wait (session-pool) | MODIFIED | Pass | `packages/session-pool/src/server/interrupt.ts:58-63`, `packages/session-pool/src/server/interrupt.ts:76-137`, `packages/session-pool/src/server/interrupt.ts:79-96`, `packages/session-pool/src/server/main-sessions.ts:80`, `packages/session-pool/src/server/main-sessions.ts:86`, `packages/session-pool/src/server/replace.ts:106`, `packages/session-pool/src/server/cut-turn.ts:15` |
| Unread Inputs move to a replacement session (inputs) | MODIFIED | Pass | `packages/inputs/src/server/transfer.ts:36-60`, `packages/inputs/src/server/transfer.ts:48-50`, `packages/inputs/src/server/transfer.ts:62-78`, `packages/inputs/src/server/transfer.ts:73-74`, `packages/inputs/src/store/input-repository.ts:227-245`, `packages/inputs/src/domain/rules.ts:7-8` |
| Main session at app start (change-lifecycle) | ADDED | Pass | `apps/web/src/lib/server/composition/wire-session-start.ts:63`, `packages/changes/src/server/continue-main-sessions.ts:9`, `packages/changes/src/server/continue-main-sessions.ts:13`, `packages/changes/src/server/start.ts:118`, `packages/session-pool/src/server/main-sessions.ts:73` |
| Limits of the app start step (change-lifecycle) | ADDED | Pass | `packages/changes/src/server/continue-main-sessions.ts:40`, `packages/changes/src/server/continue-main-sessions.ts:25`, `packages/changes/src/server/start.ts:63`, `packages/changes/src/server/continue-main-sessions.ts:48` |
| Main session (change-lifecycle) | MODIFIED | Pass | `packages/changes/src/domain/change.ts:39`, `packages/changes/src/server/start.ts:55`, `packages/changes/src/server/brief-main-session.ts:50`, `packages/changes/src/server/brief-main-session.ts:79`, `packages/changes/src/server/brief-main-session.ts:116`, `packages/changes/src/server/brief-main-session.ts:140`, `apps/web/src/lib/server/composition/changes-adapters.ts:62`, `packages/changes/src/server/start.ts:98`, `packages/changes/src/server/start.ts:129`, `packages/changes/src/domain/status.ts:56`, `packages/changes/src/server/brief-main-session.ts:160` |
| Interrupt (change-lifecycle) | MODIFIED | Pass | `packages/changes/src/domain/lifecycle.ts:103`, `packages/changes/src/server/commands.ts:171`, `packages/session-pool/src/server/main-sessions.ts:118` |
| Abandon (change-lifecycle) | MODIFIED | Pass | `packages/changes/src/server/commands.ts:160`, `packages/changes/src/server/port-effects.ts:47`, `packages/session-pool/src/server/main-sessions.ts:125` |
| Merge recorded (change-lifecycle) | MODIFIED | Pass | `packages/changes/src/server/phases.ts:66`, `packages/changes/src/server/port-effects.ts:47` |
| Phase entry Input (change-lifecycle) | MODIFIED | Pass | `packages/changes/src/server/phase-entry.ts:83`, `packages/changes/src/server/phase-entry.ts:89`, `packages/changes/src/server/phases.ts:41`, `packages/changes/src/server/phases.ts:200` |
| Phase entry failures after commit (change-lifecycle) | MODIFIED | Pass | `packages/changes/src/server/phase-entry.ts:74`, `packages/changes/src/server/phase-entry.ts:90`, `packages/changes/src/server/port-effects.ts:19` |
| Status reasons (change-lifecycle) | MODIFIED | Pass | `packages/changes/src/domain/status.ts:56` |
| Open work wiring (composition-root) | ADDED | Pass | `apps/web/src/lib/server/composition/open-work.ts:30`, `apps/web/src/lib/server/composition/open-work.ts:17`, `apps/web/src/lib/server/composition/wire-sessions.ts:123` |
| Timelines wiring (composition-root) | MODIFIED | Pass | `apps/web/src/lib/features/timelines/server/timeline-actions.ts:67`, `apps/web/src/lib/features/timelines/domain/bodies.ts:22` |
| Shaping sessions wiring (composition-root) | MODIFIED | Pass | `apps/web/src/lib/server/composition/wire-shaping-sessions.ts:47`, `apps/web/src/lib/server/composition/wire-shaping-sessions.ts:86` |
| Shaping sessions at start (composition-root) | MODIFIED | Pass | `apps/web/src/lib/server/composition/wire-session-start.ts:24`, `apps/web/src/lib/server/composition/wire-session-start.ts:32`, `apps/web/src/lib/server/composition/wire-session-start.ts:63`, `apps/web/src/lib/server/composition/wire-shaping-sessions.ts:154`, `apps/web/src/lib/server/composition/compose.ts:394` |
| Shaping session request (composition-root) | MODIFIED | Pass | `apps/web/src/lib/server/composition/shaping-session-request.ts:104`, `apps/web/src/lib/server/composition/shaping-session-request.ts:115` |
| App container composition (composition-root) | MODIFIED | Pass (W1) | `apps/web/src/lib/server/composition/wire-requests.ts:58`, `apps/web/src/lib/server/composition/wire-requests.ts:72`, `apps/web/src/lib/server/composition/requests-adapters.ts:130`, `apps/web/src/lib/server/composition/main-sessions-reader.ts:9` |
| Revising a request (requests) | MODIFIED | Pass | `packages/requests/src/domain/rounds.ts:98`, `packages/requests/src/domain/rounds.ts:111` |
| Discussion does not answer (requests) | MODIFIED | Pass | `packages/requests/src/domain/thread.ts:13`, `packages/requests/src/domain/thread.ts:20`, `packages/requests/src/domain/thread.ts:47` |
| Inputs reach the asker (requests) | MODIFIED | Pass | `packages/requests/src/server/input-effect.ts:11`, `packages/requests/src/server/input-effect.ts:92`, `packages/requests/src/server/input-effect.ts:113`, `packages/requests/src/server/run-command.ts:51` |
| Result delivery (scout-results) | MODIFIED | Pass | `packages/scouts/src/server/effect-handlers.ts:23`, `packages/scouts/src/server/effect-handlers.ts:24`, `packages/scouts/src/server/effect-handlers.ts:26`, `packages/scouts/src/server/effects.ts:9`, `tests/web/composition/scouts-adapters.test.ts:113`, `packages/scouts/tests/server/effect-handlers.test.ts:79` |
| Scout session closed after submit (scout-results) | MODIFIED | Pass | `packages/scouts/src/server/effect-handlers.ts:41`, `packages/scouts/src/server/effects.ts:15`, `packages/session-pool/src/server/recovery.ts:167` |
| Incoming findings (review-findings) | MODIFIED | Pass | `packages/reviews/src/server/handoff.ts:16`, `packages/reviews/src/server/handoff.ts:61`, `packages/reviews/src/server/handoff.ts:72`, `packages/reviews/src/domain/handoff-key.ts:6`, `packages/reviews/src/server/closing.ts:160`, `packages/reviews/src/server/reads.ts:257` |
| Session, model and effort per round (fix-loop) | MODIFIED | Pass | `packages/fix-loop/src/server/deliver-task.ts:98`, `packages/fix-loop/src/server/deliver-task.ts:101` |
| Lost implementer session (fix-loop) | MODIFIED | Pass | `packages/fix-loop/src/server/building-step.ts:38`, `packages/fix-loop/src/server/building-step.ts:40`, `packages/fix-loop/src/server/building-step.ts:89` |
| Implementer task (fix-loop) | MODIFIED | Pass | `packages/fix-loop/src/server/fit-task.ts:9`, `packages/fix-loop/src/server/fit-task.ts:31`, `packages/fix-loop/src/server/fit-task.ts:77`, `packages/fix-loop/src/server/fit-task.ts:98`, `packages/fix-loop/src/server/task-text.ts:108` |
| Stopping builds (fix-loop) | MODIFIED | Pass | `packages/fix-loop/src/domain/stops.ts:17`, `packages/fix-loop/src/server/build-store.ts:118`, `packages/fix-loop/src/server/build-store.ts:132`, `packages/fix-loop/src/server/building-step.ts:95` |
| End of a review dispatch (fix-loop) | MODIFIED | Pass | `packages/fix-loop/src/server/review-end.ts:36`, `packages/fix-loop/src/server/review-end.ts:130`, `packages/fix-loop/src/server/review-end.ts:153`, `packages/fix-loop/src/server/review-steps.ts:89`, `packages/fix-loop/src/server/review-steps.ts:97` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test: 286 of 286. Four of them are proved only in part (W2)
- [x] The project test command was run fresh in this step, on `84df3397`, under `caffeinate`

| Command | Exit | Result |
|---|---|---|
| `task check` (lint, types, unit, Rust, Go, web build) | 0 | unit 13557 pass, 0 fail, 4 skip; Rust 268 pass, 0 fail, 3 ignored; Go ok |
| `task test:os` | 0 | 35 pass, 0 fail, 2 skip |
| `task e2e:technical:replay` | 0 | 330 pass, 419 replayed |
| `task e2e:journeys:replay` | 0 | 304 pass, 405 replayed |

### New or changed scenarios (99)

The test bodies were read against the WHEN and THEN.

| Scenario | Status | Test |
|---|---|---|
| Ended session holds until it is replaced (session-pool) | Pass | `packages/session-pool/tests/server/role-holders.test.ts:59` |
| Other tasks are other roles (session-pool) | Pass | `packages/session-pool/tests/server/role-holders.test.ts:69` |
| Follower with another task (session-pool) | Pass | `packages/session-pool/tests/server/role-holders.test.ts:83` |
| Sessions stored at the same instant (session-pool) | Pass | `packages/session-pool/tests/server/role-holders.test.ts:95` |
| Successor holds the role (session-pool) | Pass | `packages/session-pool/tests/server/role-holders.test.ts:123` |
| Late Input reaches the successor (session-pool) | Pass | `packages/session-pool/tests/server/gather.test.ts:94` |
| Input during the replacement (session-pool) | Pass | `packages/session-pool/tests/server/gather.test.ts:124` |
| Replacement cut by a stop of the app (session-pool) | Pass | `packages/session-pool/tests/server/gather.test.ts:212` |
| Successor replaced before it took over (session-pool) | Pass | `packages/session-pool/tests/server/gather.test.ts:226` |
| Open effort trigger moves (session-pool) | Pass | `packages/session-pool/tests/server/gather.test.ts:105` |
| Old task stays behind (session-pool) | Pass | `packages/session-pool/tests/server/gather.test.ts:395` |
| Input waits for a successor (session-pool) | Pass | `packages/session-pool/tests/server/gather.test.ts:415` |
| Replacing for a closed change (session-pool) | Pass | `packages/session-pool/tests/server/closed-work.test.ts:62` |
| Unreadable answer (session-pool) | Pass | `packages/session-pool/tests/server/closed-work.test.ts:101` |
| Closed change at a restart (session-pool) | Pass | `packages/session-pool/tests/server/closed-work.test.ts:141` |
| Approved Shaping at a restart (session-pool) | Pass | `packages/session-pool/tests/server/closed-work.test.ts:153` |
| Subject closed while a launch waits (session-pool) | Pass | `packages/session-pool/tests/server/closed-work.test.ts:172` |
| Silent launch (session-pool) | Pass | `packages/session-pool/tests/server/silent-start.test.ts:210` |
| Silent resume (session-pool) | Pass | `packages/session-pool/tests/server/silent-start.test.ts:232` |
| Silent Shaping agent (session-pool) | Pass | `packages/session-pool/tests/server/shaping-replacements.test.ts:379` |
| Start within the limit (session-pool) | Pass | `packages/session-pool/tests/server/silent-start.test.ts:251` |
| Answer after the limit (session-pool) | Pass | `packages/session-pool/tests/server/silent-start.test.ts:267` |
| Open is idempotent per generation (session-pool) | Pass | `packages/session-pool/tests/server/open.test.ts:25` |
| Stop of a hung agent (session-pool) | Pass | `packages/session-pool/tests/server/lifecycle.test.ts:256` |
| Slow agent is not killed (session-pool) | Pass | `packages/session-pool/tests/server/lifecycle.test.ts:269` |
| Interrupt of a hung agent (session-pool) | Pass | `packages/session-pool/tests/server/lifecycle.test.ts:281` |
| Replace moves unread Inputs (session-pool) | Pass | `packages/session-pool/tests/server/lifecycle.test.ts:202` |
| Successor of a failed session keeps the brief (session-pool) | Partly, W2 | `packages/session-pool/tests/server/shaping-sessions.test.ts:128`, `packages/session-pool/tests/server/recovery.test.ts:655`, `packages/session-pool/tests/server/lifecycle.test.ts:192` |
| Two replacements at once (session-pool) | Pass | `packages/session-pool/tests/server/main-sessions.test.ts:125` |
| App start meets New session (session-pool) | Pass | `packages/session-pool/tests/server/main-sessions.test.ts:95` |
| Replacing a hung main session (session-pool) | Pass | `packages/session-pool/tests/server/main-sessions.test.ts:195` |
| Interrupt reaches the successor (session-pool) | Pass | `packages/session-pool/tests/server/main-sessions.test.ts:138` |
| Replaced session is not resumed (session-pool) | Pass | `packages/session-pool/tests/server/recovery.test.ts:580` |
| Starting main session is failed (session-pool) | Pass | `packages/session-pool/tests/server/recovery.test.ts:566` |
| Other roles continue (session-pool) | Pass | `packages/session-pool/tests/server/cut-turn.test.ts:90` |
| Main session continues (session-pool) | Pass | `packages/session-pool/tests/server/cut-turn.test.ts:90` |
| Interrupted main session is not woken (session-pool) | Pass | `packages/session-pool/tests/server/cut-turn.test.ts:139` |
| Two restarts without a turn (session-pool) | Pass | `packages/session-pool/tests/server/cut-turn.test.ts:153` |
| Replacement does not wait (session-pool) | Pass | `packages/session-pool/tests/server/interrupt.test.ts:231` |
| Automatic replacement keeps waiting (session-pool) | Pass | `packages/session-pool/tests/server/interrupt.test.ts:240`, `tests/web/composition/main-session-start.test.ts:393` |
| Instruction ends an inherited wait (session-pool) | Pass | `packages/session-pool/tests/server/interrupt.test.ts:240` |
| Named Inputs stay (inputs) | Pass | `packages/inputs/tests/server/transfer.test.ts:62` |
| Failing write moves nothing (inputs) | Pass | `packages/inputs/tests/server/transfer.test.ts:76` |
| Failed resume is replaced (change-lifecycle) | Pass | `packages/changes/tests/server/continue-main-sessions.test.ts:34` |
| Session that died before the stop (change-lifecycle) | Pass | `tests/web/composition/main-session-start.test.ts:120` |
| Session left starting (change-lifecycle) | Pass | `packages/changes/tests/server/continue-main-sessions.test.ts:72` |
| Resumed session is kept (change-lifecycle) | Pass | `tests/web/composition/main-session-start.test.ts:132` |
| Start cut before its session (change-lifecycle) | Pass | `tests/web/composition/restart-acceptance.test.ts:121` |
| Successor ends too (change-lifecycle) | Partly, W2 | `packages/changes/tests/server/continue-main-sessions.test.ts:134` |
| Stop before the opening was recorded (change-lifecycle) | Pass | `packages/changes/tests/server/continue-main-sessions.test.ts:144` |
| One change fails (change-lifecycle) | Pass | `packages/changes/tests/server/continue-main-sessions.test.ts:168` |
| Start opens the session and delivers the package (change-lifecycle) | Pass | `packages/changes/tests/server/start.test.ts:114` |
| A failed session open is retried (change-lifecycle) | Pass | `packages/changes/tests/server/start.test.ts:136` |
| A failed first phase entry is retried (change-lifecycle) | Partly, W2 | `packages/changes/tests/server/start.test.ts:154` |
| Retry after the change moved delivers the current phase (change-lifecycle) | Pass | `packages/changes/tests/server/start.test.ts:185` |
| New main session (change-lifecycle) | Pass | `packages/changes/tests/server/start.test.ts:230` |
| Successor is briefed once (change-lifecycle) | Pass | `packages/changes/tests/server/start.test.ts:262` |
| Successor of a successor (change-lifecycle) | Pass | `packages/changes/tests/server/start.test.ts:277`, `packages/session-pool/tests/server/gather.test.ts:223` |
| Unread briefing is not repeated (change-lifecycle) | Pass | `packages/changes/tests/server/start.test.ts:287`, `tests/web/composition/timelines.test.ts:263` |
| Interrupt keeps the phase (change-lifecycle) | Pass | `packages/changes/tests/server/commands.test.ts:206` |
| Abandon closes the successor (change-lifecycle) | Pass | `packages/changes/tests/server/commands.test.ts:258` |
| Phase entry reaches the successor (change-lifecycle) | Pass | `packages/changes/tests/server/phase-entry.test.ts:19` |
| Change without a main session (change-lifecycle) | Partly, W2 | `packages/changes/tests/server/phases.test.ts:820` |
| Abandoned change at a restart (composition-root) | Pass | `tests/web/composition/open-work.test.ts:207` |
| Ended review at a restart (composition-root) | Pass | `tests/web/composition/open-work.test.ts:227` |
| Dialog follows the successor (composition-root) | Pass | `tests/web/composition/timelines.test.ts:266` |
| Start opens the missing session (composition-root) | Pass | `tests/web/composition/shaping-sessions.test.ts:506` |
| A restart opens no second session (composition-root) | Pass | `tests/web/composition/shaping-sessions.test.ts:490` |
| Failed resume is replaced at once (composition-root) | Pass | `tests/web/composition/shaping-sessions.test.ts:554` |
| Limits apply to the replacement (composition-root) | Pass | `tests/web/composition/shaping-sessions.test.ts:577` |
| Container without an origin (composition-root) | Pass | `tests/web/composition/shaping-sessions.test.ts:593` |
| Started change gets a main session (composition-root) | Pass | `tests/web/composition/sessions.test.ts:244` |
| Successor revises (requests) | Pass | `packages/requests/tests/server/commands.test.ts:224` |
| Unrelated session is refused (requests) | Pass | `packages/requests/tests/server/commands.test.ts:232` |
| Successor replies (requests) | Pass | `packages/requests/tests/server/commands.test.ts:374` |
| Answer reaches the successor (requests) | Pass | `packages/requests/tests/server/input-effect.test.ts:66` |
| Asker replaced while the answer is on its way (requests) | Pass | `tests/web/composition/requests.test.ts:363` |
| Closed subject gets no Input (scout-results) | Pass | `tests/web/composition/scouts-adapters.test.ts:113`, `packages/scouts/tests/server/effect-handlers.test.ts:79` |
| Closed session of an open Shaping (scout-results) | Pass | `tests/web/composition/scouts-adapters.test.ts:101` |
| Scout resumed after submit is closed (scout-results) | Pass | `tests/web/composition/wire.test.ts:2343` |
| Failed handoff keeps the disposition (review-findings) | Pass | `packages/reviews/tests/server/closing.test.ts:291` |
| Context Input is found in one query (review-findings) | Pass | `tests/web/composition/reviews-adapters.test.ts:276` |
| Stop right after the disposition (review-findings) | Pass | `tests/web/composition/reviews.test.ts:403` |
| Finding recorded while the context is written (review-findings) | Pass | `tests/web/composition/reviews.test.ts:426` |
| Successor learns of an earlier finding once (review-findings) | Pass | `tests/web/composition/reviews.test.ts:515` |
| Closed or removed target (review-findings) | Pass | `packages/reviews/tests/server/closing.test.ts:343`, `tests/web/composition/reviews-adapters.test.ts:127` |
| Handoff to an interrupted session (review-findings) | Pass | `tests/web/composition/reviews.test.ts:495` |
| Another text names the finding (review-findings) | Pass | `packages/reviews/tests/server/closing.test.ts:305` |
| Round five on a busy session (fix-loop) | Pass | `packages/fix-loop/tests/server/start-round.test.ts:301` |
| Round five on a session that is launching (fix-loop) | Pass | `packages/fix-loop/tests/server/start-round.test.ts:316`, `tests/web/composition/fix-loop.test.ts:491` |
| Unread note reaches the replacement (fix-loop) | Pass | `packages/fix-loop/tests/server/start-round.test.ts:500` |
| New dispatch starts clean (fix-loop) | Pass | `packages/fix-loop/tests/server/start-round.test.ts:533` |
| Long history is cut (fix-loop) | Pass | `packages/fix-loop/tests/server/fit-task.test.ts:58` |
| Long findings are shortened (fix-loop) | Pass | `packages/fix-loop/tests/server/fit-task.test.ts:73` |
| Long requirements (fix-loop) | Pass | `packages/fix-loop/tests/server/fit-task.test.ts:92` |
| Task within the limit (fix-loop) | Pass | `packages/fix-loop/tests/server/fit-task.test.ts:104` |
| Predecessor closed after its successor (fix-loop) | Pass | `tests/web/composition/fix-loop.test.ts:341` |
| Late successor of an ended dispatch (fix-loop) | Pass | `tests/web/composition/fix-loop.test.ts:357` |
| Successor of a running dispatch (fix-loop) | Pass | `tests/web/composition/fix-loop.test.ts:375` |

`Interrupt of a hung agent` observes that the pool never asks the port to close the session, which is the only way it ends an agent process.

### Unchanged scenarios (187)

A test exists for each; for these the bodies were not compared again.

- Abandoned name stays taken; Dependent of an abandoned change; Abandon during a merge (change-lifecycle) → `packages/changes/tests/server/commands.test.ts`
- Repeated entry is enqueued once (change-lifecycle) → `packages/changes/tests/server/phase-entry.test.ts`
- Merge needs the Ship gate; Merge satisfies dependents; Merge and doc versions commit together; Refused delta keeps the change open; Next phase sends the phase entry with its milestone; Return sends the phase entry with the return; Stuck raised sends no phase entry; Refused move sends nothing; Merge sends no phase entry; Failed render does not refuse the move; Refused enqueue does not refuse the move (change-lifecycle) → `packages/changes/tests/server/phases.test.ts`
- Signals and the change both give reasons (change-lifecycle) → `packages/changes/tests/server/reads.test.ts`
- Incoming findings are delivered at Start (change-lifecycle) → `packages/changes/tests/server/start.test.ts`
- Abandon releases spec locks (change-lifecycle) → `tests/web/composition/change-units.test.ts`
- A failing handler is logged (composition-root) → `packages/contracts/tests/app/publish.test.ts`
- Retry of an effect that is not failed (composition-root) → `packages/store/tests/outbox/effect-runner.test.ts`
- Container from AppConfig; Default attention source reports nothing; App settings default from the home directory; Settings reach the adapters; Tea config path reaches the forge services; No DSN binds the no-op tracer; DSN binds the Sentry adapters; Durable docs service uses the app store; Model pools service uses the app store and limits; Orchestrator keys live in the data directory; Project and pool guard each other; Data directory from before the orchestrator providers migration; Data directory from before the mcp migrations; Data directory from before the dialogs migrations; Data directory from before the mcplibrary migrations; Skill library service uses the app store and data dir; MCP library service reads variables from the process environment; Pack switch guard is wired; Data directory from before the packs migrations; Data directory from before the changes migrations; Data directory from before the sessions migrations; Data directory from before the requests migrations; Data directory from before the shapings migrations; Data directory from before the units migrations; Data directory from before the reviews migrations (composition-root) → `tests/web/composition/compose.test.ts`
- Durable docs item source feeds the index; Living requirement is evidence (composition-root) → `tests/web/composition/doc-items.test.ts`
- Any command's effect runs without the timer; A duplicate effect kind fails composition; Failed effect is logged at error; Retry through the failed effects service runs the effect; Effects are not woken by events; Outbox retention reads the app setting (composition-root) → `tests/web/composition/effects.test.ts`
- Attention source counts waiting requests (composition-root) → `tests/web/composition/notifications.test.ts`
- Approved Define gate lets a change leave define; Open request shows waiting for you; Answer reaches the asker and clears the draft; Abandoning a change withdraws its requests; Iteration cap raises a stored Stuck request (composition-root) → `tests/web/composition/requests.test.ts`
- Review exit check is bound; Gates and units read the reviews; Finding decisions resume at start; Follow-up effect handler is registered (composition-root) → `tests/web/composition/reviews.test.ts`
- Recovery waits for the origin; Disposal keeps sessions resumable (composition-root) → `tests/web/composition/sessions.test.ts`
- Request from an active Shaping; No request for a closed Shaping (composition-root) → `tests/web/composition/shaping-session-request.test.ts`
- Disposed container ignores Shaping events; Activating a Shaping opens its session; Queued Shaping gets its session on activation; Approving or declining closes the session; A failed Shaping session is replaced; Added source reaches the running session; Source added to a queued Shaping waits; Declining cancels a waiting replacement; Disposed container opens no waiting replacement (composition-root) → `tests/web/composition/shaping-sessions.test.ts`
- Timelines resolve (composition-root) → `tests/web/composition/timelines.test.ts`
- Unit exit check is bound; Units exit check can be replaced; Unit item source feeds the index; Leaving plan locks the plan; Change item source feeds the index (composition-root) → `tests/web/composition/units.test.ts`
- Store is closed last; Container from fakes; Wired item sources feed the index; Input queue from fakes; Shared read tools are registered; Unwired status reader answers unavailable; Default project forge reads the connected project's issue; Unwired project forge answers unavailable; Default project forge carries the Shaping effects; Usage from fakes; Retention sweep stops on dispose; Started change holds the project's pack; Open Shaping holds the project's pack; Approved Shaping reaches the forge through the outbox; Failed forge effects are retried at the next start; Effects dispatcher stops on dispose (composition-root) → `tests/web/composition/wire.test.ts`
- Bundled pack is installed and resolvable (composition-root) → `tests/web/composition/wire.test.ts:437`
- Dev fixture effect can be seeded failed (composition-root) → `tests/web/dev-fixture/fixture-effects.test.ts`
- Dev fixture projects use a pool model (composition-root) → `tests/web/dev-fixture/fixture-provider.test.ts`
- Model without max (fix-loop) → `packages/decider-system-one/tests/server/effort-decision.test.ts`
- Merge conflict; Nothing left to fix; Finding that waits for a decision (fix-loop) → `packages/fix-loop/tests/server/finish-round.test.ts`
- Review completed; Reviewer dies; Verdicts given; Finding could not be checked; Change moved during the review; Change moved during a verification; Finding closed before its verdict; Reviewer goes silent (fix-loop) → `packages/fix-loop/tests/server/review-steps.test.ts`
- Five red rounds; Larger budget of a pack; Round four without a session; Round four dispatched again; Round four knows the history; Implementer dies in round 2; Round four session dies in round five; Repeated deaths halt; Successor of a starting session is kept (fix-loop) → `packages/fix-loop/tests/server/start-round.test.ts`
- Return to define; Only the amended unit stops; Amendment during a finish; Changed unit loses its resting session; Interrupt halts the loop; Stopped while its finish waits; One session closed; Left and re-entered during a finish; Dispatch after a stop (fix-loop) → `packages/fix-loop/tests/server/stops.test.ts`
- Resumed round; Fresh owner; Agent text stays data (fix-loop) → `packages/fix-loop/tests/server/task-text.test.ts`
- Unread Inputs reach the replacement session; Restart keeps the queue; Transfer onto the same session is refused (inputs) → `packages/inputs/tests/server/transfer.test.ts`
- Revision of an open round (requests) → `packages/requests/tests/server/commands.test.ts:196`
- Repeated effect adds no second Input; Missing session ends the effect; Removed request ends the effect; Failure text stays out of the outbox (requests) → `packages/requests/tests/server/input-effect.test.ts`
- Discuss keeps the request open; Refused message publishes nothing; Application-raised request reaches the main session; Failed enqueue keeps the answer; Input is committed with the command; Refused command stores no effect (requests) → `packages/requests/tests/user/answers.test.ts`
- Shaping review notes reach the current session (requests) → `packages/requests/tests/user/review-answers.test.ts`
- Linked to a running change (review-findings) → `packages/reviews/tests/server/closing.test.ts`
- Target started before the disposition is recorded (review-findings) → `packages/reviews/tests/server/effect-handlers.test.ts`
- A new change gets the finding once (review-findings) → `tests/web/composition/reviews.test.ts`
- Shaping session receives the result; Delivery runs twice; Replaced parent receives the result; Abandoned survey is reported; Scout closed after submit (scout-results) → `packages/scouts/tests/server/effect-handlers.test.ts`
- Failed parent keeps the result for its replacement (scout-results) → `tests/web/composition/scouts-adapters.test.ts`
- Held Input survives an interrupt (session-pool) → `packages/session-pool/tests/acp/turns.test.ts`
- Cut turn continues; Idle session is left alone (session-pool) → `packages/session-pool/tests/server/cut-turn.test.ts`
- Wait survives a restart; Interrupt of an idle session starts no wait; Earlier wait is kept; Turn ended just before the interrupt (session-pool) → `packages/session-pool/tests/server/interrupt.test.ts`
- Interrupt stops subagents; Token is refused after close; Stopping a pending session; Stopped session refuses Inputs; Replacement keeps the brief (session-pool) → `packages/session-pool/tests/server/lifecycle.test.ts`
- Orchestrator is refused; Brief is stored bounded; Caller chooses the id (session-pool) → `packages/session-pool/tests/server/open.test.ts`
- Pending session keeps its pack after a restart; Restart delivers unread Inputs once; Failed resume keeps Inputs; Successor stored before the starting session fails; Starting session fails without a successor (session-pool) → `packages/session-pool/tests/server/recovery.test.ts`
- A source without an answer opens nothing; Ensuring twice opens one session; A failed session is replaced; An unread context moves with the replacement; A read context is not sent again (session-pool) → `packages/session-pool/tests/server/shaping-sessions.test.ts`
- The context is enqueued once (session-pool) → `packages/session-pool/tests/server/shaping-sessions.test.ts:90`
- Dispose while the agent is starting (session-pool) → `packages/session-pool/tests/server/silent-start.test.ts:151`
- Stop while the agent is starting (session-pool) → `packages/session-pool/tests/server/silent-start.test.ts:92`
- Main session carries the change brief (session-pool) → `tests/web/composition/main-session-request.test.ts`

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code, with W3
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

| Decision | Result | Evidence |
|---|---|---|
| D1 role key | matched | `packages/session-pool/src/domain/role.ts:8`, `packages/session-pool/src/server/role-holders.ts:57`, `packages/fix-loop/src/server/implementer-request.ts:52` |
| D2 gathering | matched | `packages/session-pool/src/server/gather.ts:15`, `packages/session-pool/src/server/gather.ts:41`, `packages/session-pool/src/server/wake.ts:20`, `packages/session-pool/src/server/reopen.ts:59` |
| D3 generations | matched | `packages/session-pool/src/server/open.ts:32`, `packages/session-pool/src/server/main-sessions.ts:91`, `packages/session-pool/src/store/migrations.ts:35` |
| D4 flag, no id | matched | `packages/changes/src/domain/change.ts:39`, `packages/changes/src/store/rows.ts:81` |
| D5 briefing | matched | `packages/changes/src/server/brief-main-session.ts:57` |
| D6 start step | matched | `apps/web/src/lib/server/composition/wire-session-start.ts:19`, `apps/web/src/lib/server/composition/wire-shaping-sessions.ts:85`, `packages/session-pool/src/server/recovery.ts:145` |
| D7 open work | matched | `packages/session-pool/src/server/open-work.ts:10`, `apps/web/src/lib/server/composition/open-work.ts:30`, `packages/session-pool/src/server/launch.ts:278`, `packages/session-pool/src/server/recovery.ts:167` |
| D8 bounds | matched | `packages/session-pool/src/server/opening.ts:15`, `packages/session-pool/src/server/lifecycle.ts:9` |
| D9 holder as asker | matched | `packages/requests/src/server/commands.ts:64`, `packages/requests/src/server/input-effect.ts:52` |
| D10 handoff | matched | `packages/reviews/src/server/handoff.ts:61` |
| D11 round 5 | matched | `packages/fix-loop/src/server/deliver-task.ts:100`, `packages/fix-loop/src/server/session-listeners.ts:48` |
| D12 task cuts | matched, text incomplete (W3) | `packages/fix-loop/src/server/fit-task.ts:95` |

| Contract | Result | Evidence |
|---|---|---|
| TransferOptions | matched | `packages/inputs/src/server/transfer.ts:20-29`, `packages/inputs/src/index.ts:13` |
| InputDelivery.transfer | matched | `packages/inputs/src/server/input-delivery.ts:44` |
| sessions.role_key | matched | `packages/session-pool/src/store/migrations.ts:115-121`, `packages/session-pool/src/store/schema.ts:12` |
| roleKeyOf | matched | `packages/session-pool/src/domain/role.ts:8` |
| SessionRecord.roleKey / NewSession.roleKey? / holdAfter? | matched | `packages/session-pool/src/store/records.ts:68`, `packages/session-pool/src/store/session-repository.ts:90` |
| SessionRepository.listBySubject | matched | `packages/session-pool/src/store/session-repository.ts:189-197` |
| SessionRepository.moveTriggers | matched | `packages/session-pool/src/store/session-repository.ts:334`, `packages/session-pool/src/store/records.ts:184` |
| RoleHolders, createRoleHolders | matched | `packages/session-pool/src/server/role-holders.ts:10-15`, `packages/session-pool/src/server/index.ts:8` |
| SessionView.current | matched | `packages/session-pool/src/server/reads.ts:30` |
| AGENT_START_LIMIT_MS, STOP_BOUND_MS | matched | `packages/session-pool/src/server/opening.ts:15`, `packages/session-pool/src/server/lifecycle.ts:9` |
| openAgent (agentId, unavailable at limit) | matched | `packages/session-pool/src/server/opening.ts:57-92` |
| gatherUnread | matched | `packages/session-pool/src/server/gather.ts:74-79` |
| OpenSessionRequest (no generation, + follows?) | matched | `packages/session-pool/src/server/deps.ts:67-86` |
| Replaced | matched | `packages/session-pool/src/server/deps.ts:131-134` |
| SessionPool.open (work-closed) | matched | `packages/session-pool/src/server/deps.ts:147` |
| SessionPool.replace (inheritWait, work-closed) | matched | `packages/session-pool/src/server/deps.ts:164`, `packages/session-pool/src/server/replace.ts:94-122` |
| SessionPoolDeps.openWork | matched | `packages/session-pool/src/server/deps.ts:252` |
| openWorkOf | matched | `apps/web/src/lib/server/composition/open-work.ts:30-33` |
| ShapingSessionSource.read | matched | `packages/session-pool/src/server/shaping-sessions.ts:47` |
| MainSessions port | matched | `packages/session-pool/src/server/main-sessions.ts:15-22`, `packages/changes/src/server/ports.ts:104-115` |
| InputSink.enqueue class?, given | matched | `packages/changes/src/server/ports.ts:137`, `apps/web/src/lib/server/composition/changes-adapters.ts:61-73` |
| IncomingFindings.of / handOver | matched | `packages/changes/src/server/ports.ts:227`, `packages/reviews/src/server/reviews-service.ts:82-84`, `packages/reviews/src/server/reads.ts:240-259` |
| ChangeState.mainSessionOpened and old-row read | matched | `packages/changes/src/domain/change.ts:39`, `packages/changes/src/store/rows.ts:32-34` |
| decideSessionOpened without session | matched | `packages/changes/src/domain/lifecycle.ts:187` |
| InputRepository.listBySessions / transfer keep | matched | `packages/inputs/src/store/input-repository.ts:26` |
| InputListScope sessionIds | matched | `packages/inputs/src/server/input-queue.ts:23-27` |
| ChangeRepository.started | matched | `packages/changes/src/store/change-repository.ts:65` |
| ChangesService.mainSession / continueMainSessions | matched | `packages/changes/src/server/changes-service.ts:55-57`, `packages/changes/src/server/continue-main-sessions.ts:40` |
| ChangesPort.mainSession | matched | `packages/orchestrator/src/server/ports.ts:43`, `packages/orchestrator/src/server/forward.ts:53` |
| AskerSessions / RequestsServiceDeps.askers | matched | `packages/requests/src/server/ports.ts:101-106`, `packages/requests/src/server/deps.ts:27` |
| decideRevise, decideReply holder param | matched | `packages/requests/src/domain/rounds.ts:89`, `packages/requests/src/domain/thread.ts:36`, `packages/requests/src/index.ts:15` |
| ParentSessions.holderOf | matched | `packages/scouts/src/server/ports.ts:17-22` |
| HandoffInputs.held | matched | `packages/reviews/src/server/ports.ts:171-175` |
| HeldHandoffs, handoffKey, findingOfHandoffKey | matched | `packages/reviews/src/server/ports.ts:163-168`, `packages/reviews/src/domain/handoff-key.ts:6-9`, `packages/reviews/src/index.ts:47` |
| Effect reviews.handoff | matched | `packages/reviews/src/server/handoff.ts:7` |
| ReviewsService.findingsForContext / handOverIncoming | matched | `packages/reviews/src/server/reviews-service.ts:82-84`, `packages/reviews/src/server/reads.ts:240-259` |
| LoopOpenRequest.follows | matched | `packages/fix-loop/src/server/implementer-request.ts:97`, `packages/fix-loop/src/server/ports.ts:61` |
| Delivered busy / work-closed | matched | `packages/fix-loop/src/server/deliver-task.ts:28`, `packages/fix-loop/src/server/building-step.ts:95` |
| MAX_TASK_CHARS, fitTask | matched | `packages/fix-loop/src/server/fit-task.ts:9` |
| fixloop_review.round_id removed | matched | `packages/fix-loop/src/store/migrations.ts:61-64` |
| FixLoopRepository.reviewsOfChange removed | matched | `packages/usage/src/store/fact-repository.ts:50` |
| MainSessionsToken | matched | `apps/web/src/lib/server/composition/wire.ts:153` |
| SessionStartToken | matched | `apps/web/src/lib/server/composition/wire-session-start.ts:16` |

Contract deviations in apply.md: the public ones are the rows `InputListScope`, `HeldHandoffs` with the key functions, `decideSessionOpened`, `InputRepository`, and `decideRevise` / `decideReply` above, and `continueMainSessions` without a stop signal; all match. The internal ones (`Delivered`, `renderImplementerTask`, `MainSessionRequest`, `bindReviews`) are in the code.

**Drift warnings** (non-blocking): W1, W3.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

**Commit range**: `25d9b1db..84df3397` (50 commits; `apply.md` names `25d9b1db..0809b2ba`, after which only `apply.md` changed). `origin/main` has no commit that the branch lacks.

---

## Issues

**CRITICAL**: none.

**WARNING**

- **W1. The composition spec names another source than the code.** `specs/composition-root/spec.md`, "App container composition", says the requests service reads the current main session from the session repository. `apps/web/src/lib/server/composition/wire-requests.ts:72` asks the bound `MainSessions` port, as design D1 says; its production adapter reads that repository, so the answer is the same. Recommendation: say "through the `MainSessions` port" in the delta before it is archived.
- **W2. Four scenarios are proved only in part.** No defect was found behind them.
  - `Successor ends too`: `packages/changes/tests/server/continue-main-sessions.test.ts:134` ends the session on a fake that notifies nobody, so it cannot show that a running app opens none. Nothing in the code reacts to the end of a main session. Recommendation: assert it through the composed app.
  - `A failed first phase entry is retried`: `packages/changes/tests/server/start.test.ts:154` counts Inputs. Recommendation: assert the two keys.
  - `Change without a main session`: `packages/changes/tests/server/phases.test.ts:820` moves `define` to `plan` instead of `plan` to `build`, and the warning is asserted without its change id in `phase-entry.test.ts:122`. Recommendation: assert the id.
  - `Successor of a failed session keeps the brief`: the test in `recovery.test.ts:655` uses a scout, and `lifecycle.test.ts:192` replaces a live main session. Recommendation: replace a failed main session there.
- **W3. Design D12 lists the cuts of the implementer task without the last one.** Spec and code (`packages/fix-loop/src/server/fit-task.ts:81`) also leave out the last findings and count them. Recommendation: add that cut to D12.

**SUGGESTION**

- No real agent was driven through a restart; all sessions in the tests are scripted. Recommendation: do it once by hand before M1 is accepted.
- The other known limitations are in `apply.md`; the final review found none that has to be fixed before the merge.

---

## Overall Decision

- [ ] PASS
- [x] PASS_WITH_WARNINGS: proceed, noting W1 to W3: two inexact sentences in the documents and four scenarios whose tests prove less than their text
- [ ] FAIL

**Next step**: run `/opsx-continue` in this worktree to create the finalize artifact, then `/opsx-archive`.
