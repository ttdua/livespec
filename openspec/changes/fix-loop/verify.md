# Verification Report

**Change**: `fix-loop`
**Verified at**: `2026-12-24 13:02`
**Iteration**: `1`
**Verifier**: `superspec.verifier` (evidence for checks 3 to 5); the parent ran checks 1, 2 and 6 and the full test run, and re-checked the findings

---

## 1. Structural Validation (`openspec validate fix-loop`)

- [x] The command passes for this change

**Result**:

```text
Change 'fix-loop' is valid   (exit 0; 15 warnings, about requirement length)
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 41 of 41

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: 57 of 57 have implementation evidence
- REMOVED, RENAMED: `Not applicable`, there are none

Collected by the verifier by reading the code; the parent checked that every requirement is listed and that the cited files and lines exist, and read a sample.

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| Fix loop wiring (composition-root) | ADDED | Pass | `apps/web/src/lib/server/composition/wire-fix-loop.ts:64,111,175`; `apps/web/src/lib/server/composition/compose.ts:248,371,379` |
| Work profiles (decider-rules) | MODIFIED | Pass | `packages/decider/src/rules/profile.ts:81,90` |
| Effort by rules (decider-rules) | MODIFIED | Pass | `packages/decider/src/rules/effort.ts:34` |
| Build mode by rules (decider-rules) | MODIFIED | Pass | `packages/decider/src/rules/build-mode.ts:39` |
| Fix loop steps (decider-rules) | MODIFIED | Pass | `packages/decider/src/rules/fix-loop.ts:16` |
| Work brief (decider-rules) | MODIFIED | Pass | `packages/decider/src/rules/brief.ts:181` |
| Fix round words (decider-system-one) | ADDED | Pass | `packages/decider-system-one/src/domain/wire.ts:118` |
| GitPort commits and history (domain-contracts) | MODIFIED | Pass | `packages/contracts/src/ports/git/port.ts:89,95`; `packages/repo-git/src/git-cli/git-cli.ts:281,295` |
| Fix loop package (fix-loop) | ADDED | Pass | `packages/fix-loop/src/store/migrations.ts:10`; `tests/repo/fix-loop-guard.test.ts:58` |
| Round number (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/start-round.ts:45`; `packages/fix-loop/src/server/build-commands.ts:82` |
| Dispatching a unit (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/build-commands.ts:24,30,82` |
| Starting a round (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/start-round.ts:17,28,48` |
| Session, model and effort per round (fix-loop) | ADDED | Pass | `packages/fix-loop/src/domain/choose-session.ts:39`; `packages/fix-loop/src/server/implementer-request.ts:44,72`; `packages/fix-loop/src/server/deliver-task.ts:80` |
| Lost implementer session (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/building-step.ts:38,76` |
| Implementer task (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/task-text.ts:79,113` |
| Implementer launch facts (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/implementer-request.ts:58,72` |
| Unit report (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/build-commands.ts:138`; `packages/fix-loop/src/server/building-step.ts:45` |
| Finishing a round (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/finish-round.ts:25,47,83,160`; `packages/fix-loop/src/domain/finish-result.ts:21` |
| Turn without a report (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/building-step.ts:45` |
| Questions and notes (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/build-commands.ts:175,230` |
| Stopping builds (fix-loop) | ADDED | Pass | `packages/fix-loop/src/domain/stops.ts:6`; `packages/fix-loop/src/server/build-store.ts:102,129`; `packages/fix-loop/src/server/settle-step.ts:23`; `packages/fix-loop/src/server/build-events.ts:37,57` |
| Messages to the main agent (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/build-end.ts:96`; `packages/fix-loop/src/server/message-text.ts:32,51`; `packages/fix-loop/src/server/effects.ts:45` |
| Dispatching a reviewer (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/dispatch-reviewer.ts:55,128` |
| Reviewer task (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/dispatch-reviewer.ts:75`; `packages/fix-loop/src/domain/review-range.ts:25`; `packages/fix-loop/src/server/task-text.ts:154` |
| Dispatching a verifier (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/dispatch-verifier.ts:36,51` |
| End of a review dispatch (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/review-steps.ts:27,77`; `packages/fix-loop/src/server/review-end.ts:27` |
| Stopping reviews (fix-loop) | ADDED | Pass | `packages/fix-loop/src/domain/stops.ts:22`; `packages/fix-loop/src/server/review-steps.ts:100`; `packages/fix-loop/src/server/review-events.ts:23` |
| No model for a subagent (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/session-listeners.ts:18`; `packages/fix-loop/src/server/review-steps.ts:100` |
| Continuing after a restart (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/resume.ts:25,33,55` |
| Failed steps (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/driver.ts:74`; `packages/fix-loop/src/server/retry-delays.ts:2`; `packages/fix-loop/src/server/build-steps.ts:82` |
| Attempts read (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/build-commands.ts:266`; `packages/fix-loop/src/store/fix-loop-repository.ts:68` |
| Fix loop tracing (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/build-steps.ts:41`; `packages/fix-loop/src/server/build-commands.ts:82`; `packages/fix-loop/src/server/build-end.ts:96` |
| Eligible models regardless of slots (model-pools) | ADDED | Pass | `packages/model-pools/src/server/pools/candidates.ts:37` |
| Cancelling a round (review-findings) | ADDED | Pass | `packages/reviews/src/server/rounds.ts:276,325` |
| Re-review after every finding is closed (review-findings) | MODIFIED | Pass | `packages/reviews/src/domain/rounds.ts:25` |
| Review-round cap (review-findings) | MODIFIED | Pass | `packages/reviews/src/domain/rounds.ts:62` |
| Review clean check (review-findings) | MODIFIED | Pass | `packages/reviews/src/domain/clean.ts:42` |
| Gate and unit adapters (review-findings) | MODIFIED | Pass | `packages/reviews/src/server/adapters.ts:95,127` |
| Round four candidates (session-pool) | ADDED | Pass | `packages/session-pool/src/server/round-four.ts:8`; `packages/session-pool/src/server/launch-decision.ts:143` |
| Pinned launch (session-pool) | ADDED | Pass | `packages/session-pool/src/server/pinned-launch.ts:10`; `packages/session-pool/src/server/launch-decision.ts:166` |
| Dispatch facts survive (session-pool) | ADDED | Pass | `packages/session-pool/src/server/reopen.ts:27`; `packages/session-pool/src/store/migrations.ts:100` |
| Resting a session (session-pool) | ADDED | Pass | `packages/session-pool/src/server/resting.ts:28,83`; `packages/session-pool/src/server/recovery.ts:143` |
| Fix round effort (session-pool) | ADDED | Pass | `packages/session-pool/src/server/fix-round-effort.ts:18,60` |
| Turn end listeners (session-pool) | ADDED | Pass | `packages/session-pool/src/server/updates.ts:143`; `packages/session-pool/src/server/pool-listeners.ts:19` |
| Launch blocked listeners (session-pool) | ADDED | Pass | `packages/session-pool/src/server/launch.ts:82,224`; `packages/session-pool/src/server/launch-decision.ts:156` |
| Recovery is awaitable (session-pool) | ADDED | Pass | `packages/session-pool/src/server/pool.ts:95` |
| Interrupted subagents (session-pool) | ADDED | Pass | `packages/session-pool/src/server/lifecycle.ts:58` |
| Continue after a cut turn (session-pool) | ADDED | Pass | `packages/session-pool/src/server/cut-turn.ts:15` |
| Opening a session (session-pool) | MODIFIED | Pass | `packages/session-pool/src/server/open.ts:30`; `store/session-repository.ts` (conflict returns the stored row) |
| Session decision (session-pool) | MODIFIED | Pass | `packages/session-pool/src/server/launch-decision.ts:74,143,156,187` |
| Effort changes at milestones (session-pool) | MODIFIED | Pass | Only change is that round 5 is set outside triggers: `packages/session-pool/src/server/fix-round-effort.ts:60` |
| Usage capture (session-pool) | MODIFIED | Pass | `packages/session-pool/src/server/updates.ts:35` |
| Session lifecycle states and events (session-pool) | MODIFIED | Pass | `packages/session-pool/src/domain/session.ts:31` |
| Finish of a changed contract (units-and-evidence) | ADDED | Pass | `packages/units/src/server/evidence-commands.ts:116` |
| Worktree of a unit being fixed (units-and-evidence) | ADDED | Pass | `packages/units/src/server/worktree-cleanup.ts:23` |
| Cancelled evidence commands (units-and-evidence) | ADDED | Pass | `packages/units/src/server/evidence-commands.ts:88`; `packages/units/src/server/finish-effects.ts:78` |
| Clean worktree and unit trailer (units-and-evidence) | MODIFIED | Pass | `packages/units/src/domain/evidence.ts:152` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test: 212 of 212
- [x] The project test command was run fresh in this step

**Test command**: `task check`, in the worktree on `189f4e35`
**Result**: exit 0; unit tests 9385 pass, 0 fail, 4 skip (opt-in real-agent smoke tests); lint, Rust, Go and the web build pass.
Also `task test:os`: exit 0; 16 pass, 0 fail, 1 skip. Verifier's focused run of the seven changed packages and `tests/web/composition`: exit 0; 3336 pass, 0 fail, 4 skip.

The map is by title, so it shows that a test exists, not what it asserts. The verifier read the assertions of a sample; two were weak (suggestions 2 and 3).

| Scenario | Test |
|---|---|
| Unit built through the app (composition-root) | `tests/web/composition/fix-loop.test.ts` |
| Five rounds through the app (composition-root) | `tests/web/composition/fix-loop.test.ts` |
| Loop continues in a new container (composition-root) | `tests/web/composition/fix-loop.test.ts` |
| Stopped while finishing (composition-root) | `tests/web/composition/fix-loop.test.ts` |
| Review through the app (composition-root) | `tests/web/composition/fix-loop.test.ts` |
| Data directory from before the fixloop migrations (composition-root) | `tests/web/composition/compose.test.ts` |
| Profile table (decider-rules) | `packages/decider/tests/rules/profile.test.ts` (`workProfile` table) |
| Implementer profile from the unit (decider-rules) | `packages/decider/tests/rules/profile.test.ts` |
| Retry adds debugging (decider-rules) | `packages/decider/tests/rules/profile.test.ts` |
| Main session of a UI change (decider-rules) | `packages/decider/tests/rules/profile.test.ts` |
| Security reviewer (decider-rules) | `packages/decider/tests/rules/profile.test.ts` |
| UI reviewer (decider-rules) | `packages/decider/tests/rules/profile.test.ts` |
| Duplicate tag keeps the highest weight (decider-rules) | `packages/decider/tests/rules/profile.test.ts` |
| Performance reviewer (decider-rules) | `packages/decider/tests/rules/profile.test.ts` |
| Scout works with care (decider-rules) | `packages/decider/tests/rules/effort.test.ts` |
| Efforts by work (decider-rules) | `packages/decider/tests/rules/effort.test.ts` |
| First build is not a retry (decider-rules) | `packages/decider/tests/rules/effort.test.ts` |
| Build mode table (decider-rules) | `packages/decider/tests/rules/build-mode.test.ts` |
| Steps by round (decider-rules) | `packages/decider/tests/rules/fix-loop.test.ts` |
| Invalid round (decider-rules) | `packages/decider/tests/rules/fix-loop.test.ts` |
| Fields per kind (decider-rules) | `packages/decider/tests/rules/brief.test.ts` |
| Change main brief (decider-rules) | `packages/decider/tests/rules/brief.test.ts` |
| Last failure only on a fix round (decider-rules) | `packages/decider/tests/rules/brief.test.ts` |
| Diff size as words (decider-rules) | `packages/decider/tests/rules/brief.test.ts` |
| Large diff (decider-rules) | `packages/decider/tests/rules/brief.test.ts` |
| Words by round (decider-system-one) | `packages/decider-system-one/tests/domain/wire.test.ts` |
| Commit records message and trailers (domain-contracts) | `packages/contracts/tests/testing/git.ts` (run by packages/repo-git/tests/git-cli.contract.test.ts) |
| Nothing to commit (domain-contracts) | `packages/contracts/tests/testing/git.ts` (run by packages/repo-git/tests/git-cli.contract.test.ts) |
| Dirty status lists changed paths (domain-contracts) | `packages/contracts/tests/testing/git.ts` (run by packages/repo-git/tests/git-cli.contract.test.ts) |
| Ancestry is reported (domain-contracts) | `packages/contracts/tests/testing/git.ts` (run by packages/repo-git/tests/git-cli.contract.test.ts) |
| Merge base after a merge (domain-contracts) | `packages/contracts/tests/testing/git.ts` (run by packages/repo-git/tests/git-cli.contract.test.ts) |
| Diff size (domain-contracts) | `packages/decider/tests/rules/brief.test.ts` |
| Diff of a commit with itself (domain-contracts) | `packages/contracts/tests/testing/git.ts` (run by packages/repo-git/tests/git-cli.contract.test.ts) |
| Domain stays pure (fix-loop) | `tests/repo/scouts-guard.test.ts` |
| Migrations create the tables (fix-loop) | `packages/fix-loop/tests/store/fix-loop-repository.test.ts` |
| Round follows the receipts (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts` |
| Budget restart (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts` |
| Unit dispatched (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts` |
| Refusals store nothing (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts` |
| Stuck unit raises its request (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts` |
| Reopened unit (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts` |
| Green before any work (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts` |
| Environment repaired (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts` |
| Contract changed after the start receipt (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts` |
| Stopped during the start receipt (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts` |
| Paused between rounds (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts` |
| Five red rounds (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts` |
| Model without max (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts` |
| Larger budget of a pack (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts` |
| Round four without a session (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts` |
| Round four dispatched again (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts` |
| Round four knows the history (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts` |
| Implementer dies in round 2 (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts` |
| Round four session dies in round five (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts` |
| Repeated deaths halt (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts` |
| Successor of a starting session is kept (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts` |
| Resumed round (fix-loop) | `packages/fix-loop/tests/server/task-text.test.ts` |
| Fresh owner (fix-loop) | `packages/fix-loop/tests/server/task-text.test.ts` |
| Merge conflict (fix-loop) | `packages/fix-loop/tests/server/finish-round.test.ts` |
| Agent text stays data (fix-loop) | `packages/fix-loop/tests/server/task-text.test.ts` |
| Brief of a retry (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts` |
| Report leads to the finish (fix-loop) | `packages/fix-loop/tests/server/reports.test.ts` |
| Note waiting at the turn end (fix-loop) | `packages/fix-loop/tests/server/reports.test.ts` |
| Dirty worktree is refused at once (fix-loop) | `packages/fix-loop/tests/server/reports.test.ts` |
| Late report (fix-loop) | `packages/fix-loop/tests/server/reports.test.ts` |
| Red round continues by itself (fix-loop) | `packages/fix-loop/tests/server/finish-round.test.ts` |
| Green ends the loop with an open finding (fix-loop) | `packages/fix-loop/tests/server/finish-round.test.ts` |
| After the last round (fix-loop) | `packages/fix-loop/tests/server/finish-round.test.ts` |
| Missing trailer costs no round (fix-loop) | `packages/fix-loop/tests/server/finish-round.test.ts` |
| Dirty change worktree halts (fix-loop) | `packages/fix-loop/tests/server/finish-round.test.ts` |
| Verify cannot run after the merge (fix-loop) | `packages/fix-loop/tests/server/finish-round.test.ts` |
| Two units finish together (fix-loop) | `packages/fix-loop/tests/server/finish-round.test.ts` |
| Dispatched again after silence (fix-loop) | `packages/fix-loop/tests/server/reports.test.ts` |
| Reminder, then halt (fix-loop) | `packages/fix-loop/tests/server/reports.test.ts` |
| Waiting for an answer is not silence (fix-loop) | `packages/fix-loop/tests/server/messages.test.ts` |
| Answer clears the wait (fix-loop) | `packages/fix-loop/tests/server/messages.test.ts` |
| Return to define (fix-loop) | `packages/fix-loop/tests/server/stops.test.ts` |
| Only the amended unit stops (fix-loop) | `packages/fix-loop/tests/server/stops.test.ts` |
| Amendment during a finish (fix-loop) | `packages/fix-loop/tests/server/stops.test.ts` |
| Changed unit loses its resting session (fix-loop) | `packages/fix-loop/tests/server/stops.test.ts` |
| Interrupt halts the loop (fix-loop) | `packages/fix-loop/tests/server/stops.test.ts` |
| Stopped while its finish waits (fix-loop) | `packages/fix-loop/tests/server/stops.test.ts` |
| One session closed (fix-loop) | `packages/fix-loop/tests/server/stops.test.ts` |
| Left and re-entered during a finish (fix-loop) | `packages/fix-loop/tests/server/stops.test.ts` |
| Dispatch after a stop (fix-loop) | `packages/fix-loop/tests/server/stops.test.ts` |
| Idle main agent is woken once (fix-loop) | `packages/fix-loop/tests/server/messages.test.ts` |
| Uncommitted work of a stopped implementer (fix-loop) | `packages/fix-loop/tests/server/stops.test.ts` |
| Replaced main session (fix-loop) | `packages/fix-loop/tests/server/messages.test.ts` |
| Whole-change review (fix-loop) | `packages/fix-loop/tests/server/dispatch-reviewer.test.ts` |
| Performance persona (fix-loop) | `packages/fix-loop/tests/server/dispatch-reviewer.test.ts` |
| Round refused (fix-loop) | `packages/fix-loop/tests/server/dispatch-reviewer.test.ts` |
| Session cannot be opened (fix-loop) | `packages/fix-loop/tests/server/dispatch-reviewer.test.ts` |
| First review range (fix-loop) | `packages/fix-loop/tests/domain/review-range.test.ts` |
| Re-review is scoped and fresh (fix-loop) | `packages/fix-loop/tests/domain/review-range.test.ts` |
| Cancelled round is not the base (fix-loop) | `packages/fix-loop/tests/domain/review-range.test.ts` |
| Verifier for a finding (fix-loop) | `packages/fix-loop/tests/server/dispatch-verifier.test.ts` |
| Closed finding (fix-loop) | `packages/fix-loop/tests/server/dispatch-verifier.test.ts` |
| Review completed (fix-loop) | `packages/fix-loop/tests/server/review-steps.test.ts` |
| Reviewer dies (fix-loop) | `packages/fix-loop/tests/server/review-steps.test.ts` |
| Verdicts given (fix-loop) | `packages/fix-loop/tests/server/review-steps.test.ts` |
| Finding closed before its verdict (fix-loop) | `packages/fix-loop/tests/server/review-steps.test.ts` |
| Reviewer goes silent (fix-loop) | `packages/fix-loop/tests/server/review-steps.test.ts` |
| Return from review (fix-loop) | `packages/fix-loop/tests/server/review-steps.test.ts` |
| No implementer model (fix-loop) | `packages/fix-loop/tests/server/stops.test.ts` |
| No sandbox for a reviewer (fix-loop) | `packages/fix-loop/tests/server/review-steps.test.ts` |
| Stop between a red finish and the next round (fix-loop) | `packages/fix-loop/tests/server/resume.test.ts` |
| Stop during Verify (fix-loop) | `packages/fix-loop/tests/server/resume.test.ts` |
| Stop before the task was delivered (fix-loop) | `packages/fix-loop/tests/server/resume.test.ts` |
| Stop between the report and the finish (fix-loop) | `packages/fix-loop/tests/server/resume.test.ts` |
| Close missed before the stop of the app (fix-loop) | `packages/fix-loop/tests/server/resume.test.ts` |
| Cut turn of a reported implementer (fix-loop) | `packages/fix-loop/tests/server/resume.test.ts` |
| Command during the start (fix-loop) | `packages/fix-loop/tests/server/resume.test.ts` |
| Missed stop (fix-loop) | `packages/fix-loop/tests/server/resume.test.ts` |
| Implementer was silent at the stop (fix-loop) | `packages/fix-loop/tests/server/resume.test.ts` |
| Half-opened review (fix-loop) | `packages/fix-loop/tests/server/review-steps.test.ts` |
| Transient failure (fix-loop) | `packages/fix-loop/tests/server/tracing.test.ts` |
| Lasting failure (fix-loop) | `packages/fix-loop/tests/server/tracing.test.ts` |
| Attempts of a stuck unit (fix-loop) | `packages/fix-loop/tests/server/tracing.test.ts` |
| Halt is traced (fix-loop) | `packages/fix-loop/tests/server/tracing.test.ts` |
| Busy model is still eligible (model-pools) | `packages/model-pools/tests/server/model-pools.test.ts` |
| Disabled model is in neither list (model-pools) | `packages/model-pools/tests/server/model-pools.test.ts` |
| Round cancelled (review-findings) | `packages/reviews/tests/server/findings.test.ts` |
| Cancelled round is closed for good (review-findings) | `packages/reviews/tests/server/findings.test.ts` |
| A minor finding blocks the next round (review-findings) | `packages/reviews/tests/domain/rounds.test.ts` (`open findings of the previous round are listed`) |
| Cancelled round lets the next one open (review-findings) | `packages/reviews/tests/domain/rounds.test.ts` |
| Findings of a cancelled round still block (review-findings) | `packages/reviews/tests/domain/rounds.test.ts` |
| Fourth round raises Stuck (review-findings) | `packages/reviews/tests/server/rounds.test.ts` |
| Continue restarts the budget (review-findings) | `packages/reviews/tests/server/rounds.test.ts` |
| Another answer keeps the cap (review-findings) | `packages/reviews/tests/server/rounds.test.ts` |
| Cancelled round is not counted (review-findings) | `packages/reviews/tests/domain/rounds.test.ts` |
| New commit makes the review stale (review-findings) | `packages/reviews/tests/domain/clean.test.ts` |
| Findings of an earlier iteration still count (review-findings) | `packages/reviews/tests/domain/clean.test.ts` |
| Cancelled review is not a review (review-findings) | `packages/reviews/tests/domain/clean.test.ts` |
| Gate sees dispositions (review-findings) | `packages/reviews/tests/server/adapters.test.ts` |
| A running review blocks the gate (review-findings) | `packages/reviews/tests/server/adapters.test.ts` |
| Open unit round is not clean (review-findings) | `packages/reviews/tests/server/adapters.test.ts` |
| Whole-change finding reopens the unit (review-findings) | `packages/reviews/tests/server/adapters.test.ts` |
| Cancelled unit round leaves the earlier result (review-findings) | `packages/reviews/tests/server/adapters.test.ts` |
| Decider sees higher tiers only (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Already at the highest tier (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Unusable tier answer stays inside the offer (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Busy higher tier is waited for (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Pin is used (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Busy pinned model is waited for (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Pinned model disabled while waiting (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Pinned model is gone (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Successor keeps the pin (session-pool) | `packages/session-pool/tests/server/recovery.test.ts` |
| Rest and reattach (session-pool) | `packages/session-pool/tests/server/resting.test.ts` |
| Restart leaves it resting (session-pool) | `packages/session-pool/tests/server/resting.test.ts` |
| Input waits for the reattach (session-pool) | `packages/session-pool/tests/server/resting.test.ts` |
| Reattach fails (session-pool) | `packages/session-pool/tests/server/resting.test.ts` |
| Round five on a flagged model (session-pool) | `packages/session-pool/tests/server/fix-round-effort.test.ts` |
| Listener may use the session (session-pool) | `packages/session-pool/tests/server/pool-listeners.test.ts` |
| No model for the role (session-pool) | `packages/session-pool/tests/server/pool-listeners.test.ts` |
| No model while the pool is busy (session-pool) | `packages/session-pool/tests/server/pool-listeners.test.ts` |
| Eligible models that cannot be used (session-pool) | `packages/session-pool/tests/server/pool-listeners.test.ts` |
| Unusable while another model is busy (session-pool) | `packages/session-pool/tests/server/pool-listeners.test.ts` |
| Full slots are not a block (session-pool) | `packages/session-pool/tests/server/pool-listeners.test.ts` |
| Waiting for the recovery (session-pool) | `packages/session-pool/tests/server/recovery.test.ts` |
| Interrupt is told apart from a close (session-pool) | `packages/session-pool/tests/server/lifecycle.test.ts` |
| Cut turn continues (session-pool) | `packages/session-pool/tests/server/cut-turn.test.ts` |
| Idle session is left alone (session-pool) | `packages/session-pool/tests/server/cut-turn.test.ts` |
| Open is idempotent per generation (session-pool) | `packages/session-pool/tests/server/open.test.ts` |
| Orchestrator is refused (session-pool) | `packages/session-pool/tests/server/open.test.ts` |
| Brief is stored bounded (session-pool) | `packages/session-pool/tests/server/open.test.ts` |
| Caller chooses the id (session-pool) | `packages/session-pool/tests/server/open.test.ts` |
| Decider picks the model (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Decision is linked to the session (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Every decider fails (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| No candidate keeps the session pending (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Effort is clamped (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Unknown agent is not offered for a reviewer (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Only unknown agents keep a reviewer pending (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Unknown agent still serves writing roles (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Next decision uses the changed independence setting (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Failed setting read counts as off (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Rules fallback honours the setting (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Launch request carries the brief and facts (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Each candidate carries its own efforts (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Launch without a brief (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Launch sends the derived signal (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Rules fallback sees the risk (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Host without a sandbox keeps a reviewer pending (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Host without a sandbox still runs writing roles (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Attempt history is sent (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Milestone waits for the turn boundary (session-pool) | `packages/session-pool/tests/server/milestones.test.ts` |
| Flagged model is never changed (session-pool) | `packages/session-pool/tests/server/milestones.test.ts` |
| Chat message never asks (session-pool) | `packages/session-pool/tests/server/effort-batch.test.ts` |
| Chat trigger is delivered at once and decided at the step boundary (session-pool) | `packages/session-pool/tests/server/effort-batch.test.ts` |
| Triggers of one step make one request (session-pool) | `packages/session-pool/tests/server/effort-batch.test.ts` |
| Triggers during a running decision wait for the next boundary (session-pool) | `packages/session-pool/tests/server/effort-batch.test.ts` |
| Milestone absorbs pending triggers (session-pool) | `packages/session-pool/tests/server/milestones.test.ts` |
| Idle session decides at the first boundary of its turn (session-pool) | `packages/session-pool/tests/server/effort-batch.test.ts` |
| Failed batch keeps the effort (session-pool) | `packages/session-pool/tests/server/effort-batch.test.ts` |
| Subagent triggers are settled as kept (session-pool) | `packages/session-pool/tests/server/effort-batch.test.ts` |
| Repeated trigger id makes no request (session-pool) | `packages/session-pool/tests/server/effort-batch.test.ts` |
| Undecided trigger after a restart (session-pool) | `packages/session-pool/tests/server/recovery.test.ts` |
| Same effort sends nothing (session-pool) | `packages/session-pool/tests/server/effort-batch.test.ts` |
| Cache loss is measured (session-pool) | `packages/session-pool/tests/server/milestones.test.ts` |
| Turn records usage (session-pool) | `packages/session-pool/tests/server/updates.test.ts` |
| Implementer usage names its unit (session-pool) | `packages/session-pool/tests/server/updates.test.ts` |
| Created and failed sessions publish events (session-pool) | `packages/session-pool/tests/server/launch.test.ts` |
| Agent exits (session-pool) | `packages/session-pool/tests/server/updates.test.ts` |
| Amendment approved during a finish (units-and-evidence) | `packages/units/tests/server/evidence-commands.test.ts` |
| Finding closed during its fix (units-and-evidence) | `packages/units/tests/server/evidence-commands.test.ts` |
| Leftover worktree is still removed (units-and-evidence) | `packages/units/tests/server/evidence-commands.test.ts` |
| Cancelled after the merge (units-and-evidence) | `packages/units/tests/server/evidence-commands.test.ts` |
| Finishing with uncommitted changes is refused (units-and-evidence) | `packages/units/tests/server/evidence-commands.test.ts` |
| Missing trailer (units-and-evidence) | `packages/units/tests/domain/evidence.test.ts` |
| Merged-in commits are not the unit's (units-and-evidence) | `packages/units/tests/domain/evidence.test.ts` |
| Conflict resolved by a merge only (units-and-evidence) | `packages/units/tests/server/evidence-commands.test.ts` |
| Evidence repeated after an environment failure (units-and-evidence) | `packages/units/tests/domain/evidence.test.ts` |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions D1 to D20 match the code
- [x] Every entry of the plan.md Contracts table matches the code, with the deviations recorded in apply.md as the expected state

**Contracts compared**: `FixLoopStep`, `roundFourShortlist`, `ReviewerPersona`, `WorkFacts`, `WorkBrief`, `GitPort.mergeBase` and `diffStat`, `Round.state`, `cancelRound`, `UnitsErrorCode`, `SessionPin`, `OpenSessionRequest`, `SessionRecord`, `NewSession`, `PoolSessionStateName`, `PoolSessionState`, `SessionEvent`, both migrations, `ModelPools.eligibleModels`, the `SessionPool` additions, the build and review-dispatch types, the `Loop*` facts and ports, `UnitReport`, `Attempt`, the input keys, `FixLoopRepository`, `FixLoopService`, `FixLoopServiceDeps`, the effects, `AppDatabase`: all matched.

**Drift warnings** (non-blocking): None.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

**Commit range**: `388bd0b2..189f4e35`

`origin/main` is one commit ahead (`ba9328f9`, #362). It merges without a conflict; the merged result was not tested.

---

## Issues

**CRITICAL**: none.

**WARNING**
1. An empty review range across phases. `packages/fix-loop/src/domain/review-range.ts:26` takes the latest completed round of the subject in any phase. After a whole-change review in `build` at commit H, the first one in `review` at H gets the range `H..H` (reproduced by calling the function). Its reviewer sees no diff, and completing it can satisfy `review-clean`. The code follows the letter of "Reviewer task"; `review-findings` counts a subject per phase. Recommendation: count rounds of the current phase only, with a scenario; `LoopRound` gains `phaseId`. The owner decides.
2. Three limitations in apply.md have no issue: the late recovery successor, the enabled model that does not wake a waiting launch, and the repeated `no-candidate` decisions. Recommendation: open one issue for the pool's waiting launches and one for the late successor.

**SUGGESTION**
1. `packages/fix-loop/src/server/build-commands.ts:186`: a question on a change without a main session does not mark the build as waiting. Deliberate, but not in the spec or apply.md. Add the exception to "Questions and notes".
2. `packages/fix-loop/tests/server/dispatch-reviewer.test.ts:27` does not assert the `whole-change` role prompt. Add a session-pool test of that default.
3. `packages/fix-loop/tests/server/start-round.test.ts:247` sets the highest level on the fake. Add a pool test with a model whose top level is `xhigh`.
4. `reviewByRound` (`packages/fix-loop/src/server/ports.ts:152`) has no production caller. Remove it unless #40 uses it.

**Not verified**: the loop with a real agent, and end to end through a UI or CLI. Nothing calls the service until #40.

---

## Overall Decision

- [ ] PASS
- [x] PASS_WITH_WARNINGS: warning 1 needs the owner's decision before finalize
- [ ] FAIL

**Next step**: decide warning 1. If it is fixed now, amend the spec, run `/opsx-apply` and verify again; otherwise open an issue and run `/opsx-continue` in this worktree to finalize.
