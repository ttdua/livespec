# Verification Report

**Change**: `fix-loop`
**Verified at**: `2026-12-24 13:33`
**Iteration**: `2`
**Verifier**: `superspec.verifier` (evidence for checks 3 to 5); the parent ran checks 1, 2 and 6 and the full test run, and re-checked the tables and the findings

---

## 1. Structural Validation (`openspec validate fix-loop`)

- [x] The command passes for this change

**Result**:

```text
Change 'fix-loop' is valid
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 44 of 44

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: 57 of 57 have implementation evidence
- REMOVED, RENAMED: `Not applicable`, there are none

Collected by the verifier by reading the code. The parent checked by script that every requirement is listed and that every cited file and line exists.

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| Fix loop wiring (composition-root) | ADDED | Pass | `apps/web/src/lib/server/composition/wire-fix-loop.ts:111`, `apps/web/src/lib/server/composition/compose.ts:248`, `apps/web/src/lib/server/composition/compose.ts:371`, `apps/web/src/lib/server/composition/compose.ts:379`, `apps/web/src/lib/server/composition/wire-effects.ts:96` |
| Work profiles (decider-rules) | MODIFIED | Pass | `packages/decider/src/rules/work.ts:6`, `packages/decider/src/rules/profile.ts:86`, `packages/decider/src/rules/profile.ts:92` |
| Effort by rules (decider-rules) | MODIFIED | Pass | `packages/decider/src/rules/effort.ts:37` |
| Build mode by rules (decider-rules) | MODIFIED | Pass | `packages/decider/src/rules/build-mode.ts:39` |
| Fix loop steps (decider-rules) | MODIFIED | Pass | `packages/decider/src/rules/fix-loop.ts:16` |
| Work brief (decider-rules) | MODIFIED | Pass | `packages/decider/src/rules/brief.ts:181` |
| Eligible models regardless of slots (model-pools) | ADDED | Pass | `packages/model-pools/src/server/pools/candidates.ts:37`, `packages/model-pools/src/server/pools/candidates.ts:56` |
| Fix round words (decider-system-one) | ADDED | Pass | `packages/decider-system-one/src/domain/wire.ts:118` |
| Round four candidates (session-pool) | ADDED | Pass | `packages/session-pool/src/server/round-four.ts:8`, `packages/session-pool/src/server/launch-decision.ts:143`, `packages/decider/src/rules/fix-loop.ts:30` |
| Pinned launch (session-pool) | ADDED | Pass | `packages/session-pool/src/server/pinned-launch.ts:10`, `packages/session-pool/src/server/launch-decision.ts:166`, `packages/session-pool/src/server/launch.ts:84` |
| Dispatch facts survive (session-pool) | ADDED | Pass | `packages/session-pool/src/store/migrations.ts:100`, `packages/session-pool/src/server/reopen.ts:30` |
| Resting a session (session-pool) | ADDED | Pass | `packages/session-pool/src/server/resting.ts:28`, `packages/session-pool/src/server/resting.ts:83`, `packages/session-pool/src/server/recovery.ts:144` |
| Fix round effort (session-pool) | ADDED | Pass | `packages/session-pool/src/server/fix-round-effort.ts:60`, `packages/session-pool/src/server/fix-round-effort.ts:18` |
| Turn end listeners (session-pool) | ADDED | Pass | `packages/session-pool/src/server/updates.ts:143`, `packages/session-pool/src/server/pool-listeners.ts:19` |
| Launch blocked listeners (session-pool) | ADDED | Pass | `packages/session-pool/src/server/launch.ts:227`, `packages/session-pool/src/server/launch-decisions.ts:36`, `packages/session-pool/src/server/launch-decision.ts:184` |
| Recovery is awaitable (session-pool) | ADDED | Pass | `packages/session-pool/src/server/pool.ts:95` |
| Interrupted subagents (session-pool) | ADDED | Pass | `packages/session-pool/src/server/lifecycle.ts:58`, `packages/session-pool/src/server/ending.ts:27` |
| Continue after a cut turn (session-pool) | ADDED | Pass | `packages/session-pool/src/server/cut-turn.ts:15`, `packages/session-pool/src/server/recovery.ts:91` |
| Opening a session (session-pool) | MODIFIED | Pass | `packages/session-pool/src/server/open.ts:30`, `packages/session-pool/src/server/open.ts:43` |
| Session decision (session-pool) | MODIFIED | Pass | `packages/session-pool/src/server/launch-decision.ts:74`, `packages/session-pool/src/server/launch-decision.ts:156`, `packages/session-pool/src/server/launch-decision.ts:241` |
| Effort changes at milestones (session-pool) | MODIFIED | Pass | `packages/session-pool/src/server/fix-round-effort.ts:33`, `packages/session-pool/src/server/fix-round-effort.ts:60` |
| Usage capture (session-pool) | MODIFIED | Pass | `packages/session-pool/src/server/updates.ts:35` |
| Session lifecycle states and events (session-pool) | MODIFIED | Pass | `packages/session-pool/src/domain/session.ts:31`, `packages/session-pool/src/domain/values.ts:8` |
| GitPort commits and history (domain-contracts) | MODIFIED | Pass | `packages/contracts/src/ports/git/port.ts:89`, `packages/repo-git/src/git-cli/git-cli.ts:281`, `packages/repo-git/src/git-cli/git-cli.ts:295`, `packages/repo-git/src/git-cli/parse.ts:46` |
| Finish of a changed contract (units-and-evidence) | ADDED | Pass | `packages/units/src/server/evidence-commands.ts:116` |
| Worktree of a unit being fixed (units-and-evidence) | ADDED | Pass | `packages/units/src/server/worktree-cleanup.ts:23`, `packages/units/src/domain/status.ts:32` — requirement text holds; see the stranded-commits WARNING |
| Cancelled evidence commands (units-and-evidence) | ADDED | Pass | `packages/units/src/server/evidence-commands.ts:88`, `packages/units/src/server/finish-effects.ts:78` |
| Clean worktree and unit trailer (units-and-evidence) | MODIFIED | Pass | `packages/units/src/domain/evidence.ts:152`, `packages/units/src/domain/evidence.ts:172` |
| Cancelling a round (review-findings) | ADDED | Pass | `packages/reviews/src/server/rounds.ts:325`, `packages/reviews/src/server/rounds.ts:276` |
| Re-review after every finding is closed (review-findings) | MODIFIED | Pass | `packages/reviews/src/domain/rounds.ts:28` |
| Review-round cap (review-findings) | MODIFIED | Pass | `packages/reviews/src/domain/rounds.ts:63` |
| Review clean check (review-findings) | MODIFIED | Pass | `packages/reviews/src/domain/clean.ts:42` |
| Gate and unit adapters (review-findings) | MODIFIED | Pass | `packages/reviews/src/server/adapters.ts:95`, `packages/reviews/src/server/adapters.ts:127` |
| Fix loop package (fix-loop) | ADDED | Pass | `packages/fix-loop/src/store/migrations.ts:5`, `packages/fix-loop/src/server/ports.ts:137`, `packages/fix-loop/src/index.ts:1` |
| Round number (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/build-commands.ts:76`, `packages/fix-loop/src/server/start-round.ts:46` |
| Dispatching a unit (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/build-commands.ts:24`, `packages/fix-loop/src/server/build-commands.ts:30`, `packages/fix-loop/src/server/build-commands.ts:94` |
| Starting a round (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/start-round.ts:17`, `packages/fix-loop/src/server/start-round.ts:28`, `packages/fix-loop/src/server/start-round.ts:48` |
| Session, model and effort per round (fix-loop) | ADDED | Pass | `packages/fix-loop/src/domain/choose-session.ts:39`, `packages/fix-loop/src/server/deliver-task.ts:80`, `packages/fix-loop/src/server/implementer-request.ts:44` |
| Lost implementer session (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/building-step.ts:38`, `packages/fix-loop/src/server/building-step.ts:95`, `packages/fix-loop/src/domain/build.ts:6` |
| Implementer task (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/task-text.ts:113`, `packages/fix-loop/src/server/task-text.ts:79` |
| Implementer launch facts (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/implementer-request.ts:58`, `packages/fix-loop/src/server/implementer-request.ts:72` |
| Unit report (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/build-commands.ts:138`, `packages/fix-loop/src/domain/report.ts:34`, `packages/fix-loop/src/server/building-step.ts:57` |
| Finishing a round (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/finish-round.ts:25`, `packages/fix-loop/src/domain/finish-result.ts:21`, `packages/fix-loop/src/server/finish-round.ts:160` |
| Turn without a report (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/building-step.ts:45`, `packages/fix-loop/src/server/building-step.ts:63` |
| Questions and notes (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/build-commands.ts:175`, `packages/fix-loop/src/server/build-commands.ts:230` |
| Stopping builds (fix-loop) | ADDED | Pass | `packages/fix-loop/src/domain/stops.ts:6`, `packages/fix-loop/src/server/build-store.ts:102`, `packages/fix-loop/src/server/build-events.ts:37`, `packages/fix-loop/src/server/settle-step.ts:23` |
| Messages to the main agent (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/message-text.ts:32`, `packages/fix-loop/src/server/effects.ts:45`, `packages/fix-loop/src/server/build-end.ts:68` |
| Dispatching a reviewer (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/dispatch-reviewer.ts:55`, `packages/fix-loop/src/server/dispatch-reviewer.ts:129`, `packages/fix-loop/src/server/open-review.ts:99` |
| Reviewer task (fix-loop) | ADDED | Pass | `packages/fix-loop/src/domain/review-range.ts:27`, `packages/fix-loop/src/server/task-text.ts:154`, `packages/fix-loop/src/server/builder-models.ts:9` |
| Dispatching a verifier (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/dispatch-verifier.ts:36` |
| End of a review dispatch (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/review-steps.ts:27`, `packages/fix-loop/src/server/review-steps.ts:77`, `packages/fix-loop/src/server/review-end.ts:27` |
| Stopping reviews (fix-loop) | ADDED | Pass | `packages/fix-loop/src/domain/stops.ts:22`, `packages/fix-loop/src/server/review-events.ts:23`, `packages/fix-loop/src/server/review-end.ts:57` |
| No model for a subagent (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/session-listeners.ts:18`, `packages/fix-loop/src/server/review-store.ts:48` |
| Continuing after a restart (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/resume.ts:55`, `packages/fix-loop/src/server/resume.ts:33`, `packages/fix-loop/src/server/build-facts.ts:45` |
| Failed steps (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/driver.ts:74`, `packages/fix-loop/src/server/retry-delays.ts:2`, `packages/fix-loop/src/server/build-steps.ts:82` |
| Attempts read (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/build-commands.ts:266`, `packages/fix-loop/src/store/fix-loop-repository.ts:68` |
| Fix loop tracing (fix-loop) | ADDED | Pass | `packages/fix-loop/src/server/build-steps.ts:45`, `packages/fix-loop/src/server/build-end.ts:129`, `packages/fix-loop/src/server/error-name.ts:2` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test: 214 of 214
- [x] The project test command was run fresh in this step

**Test command**: `task check`, in the worktree on `afa851d1`
**Result**: exit 0; unit tests 9390 pass, 0 fail, 4 skip (opt-in real-agent smoke tests); lint, Rust, Go and the web build pass.
Also `task test:os`: exit 0; 16 pass, 0 fail, 1 skip. Verifier's focused run of the eight changed packages and `tests/web/composition`: exit 0; 3815 pass, 0 fail, 4 skip.

The map is mostly by title, so it shows that a test exists, not what it asserts. The verifier read the assertions of a sample of 24; one asserts its THEN only in part (suggestion 1).

| Scenario | Test |
|---|---|
| Unit built through the app (composition-root) | `tests/web/composition/fix-loop.test.ts:93` |
| Five rounds through the app (composition-root) | `tests/web/composition/fix-loop.test.ts:108` |
| Loop continues in a new container (composition-root) | `tests/web/composition/fix-loop.test.ts:126` |
| Stopped while finishing (composition-root) | `tests/web/composition/fix-loop.test.ts:158` |
| Review through the app (composition-root) | `tests/web/composition/fix-loop.test.ts:284` |
| Data directory from before the fixloop migrations (composition-root) | `tests/web/composition/compose.test.ts:1131` |
| Profile table (decider-rules) | `packages/decider/tests/rules/profile.test.ts:38` |
| Implementer profile from the unit (decider-rules) | `packages/decider/tests/rules/profile.test.ts:58` |
| Retry adds debugging (decider-rules) | `packages/decider/tests/rules/profile.test.ts:70` |
| Main session of a UI change (decider-rules) | `packages/decider/tests/rules/profile.test.ts:82` |
| Security reviewer (decider-rules) | `packages/decider/tests/rules/profile.test.ts:94` |
| UI reviewer (decider-rules) | `packages/decider/tests/rules/profile.test.ts:101` |
| Duplicate tag keeps the highest weight (decider-rules) | `packages/decider/tests/rules/profile.test.ts:114` |
| Performance reviewer (decider-rules) | `packages/decider/tests/rules/profile.test.ts:108` |
| Scout works with care (decider-rules) | `packages/decider/tests/rules/effort.test.ts:38` |
| Efforts by work (decider-rules) | `packages/decider/tests/rules/effort.test.ts:59` |
| First build is not a retry (decider-rules) | `packages/decider/tests/rules/effort.test.ts:63` |
| Build mode table (decider-rules) | `packages/decider/tests/rules/build-mode.test.ts:20` |
| Steps by round (decider-rules) | `packages/decider/tests/rules/fix-loop.test.ts:27` |
| Invalid round (decider-rules) | `packages/decider/tests/rules/fix-loop.test.ts:31` |
| Fields per kind (decider-rules) | `packages/decider/tests/rules/brief.test.ts:141` |
| Change main brief (decider-rules) | `packages/decider/tests/rules/brief.test.ts:37` |
| Last failure only on a fix round (decider-rules) | `packages/decider/tests/rules/brief.test.ts:46` |
| Diff size as words (decider-rules) | `packages/decider/tests/rules/brief.test.ts:51` |
| Large diff (decider-rules) | `packages/decider/tests/rules/brief.test.ts:67` |
| Busy model is still eligible (model-pools) | `packages/model-pools/tests/server/model-pools.test.ts:455` |
| Disabled model is in neither list (model-pools) | `packages/model-pools/tests/server/model-pools.test.ts:470` |
| Words by round (decider-system-one) | `packages/decider-system-one/tests/domain/wire.test.ts:265` |
| Decider sees higher tiers only (session-pool) | `packages/session-pool/tests/server/launch.test.ts:711` |
| Already at the highest tier (session-pool) | `packages/session-pool/tests/server/launch.test.ts:738` |
| Unusable tier answer stays inside the offer (session-pool) | `packages/session-pool/tests/server/launch.test.ts:752` |
| Busy higher tier is waited for (session-pool) | `packages/session-pool/tests/server/launch.test.ts:933` |
| Pin is used (session-pool) | `packages/session-pool/tests/server/launch.test.ts:812` |
| Busy pinned model is waited for (session-pool) | `packages/session-pool/tests/server/launch.test.ts:955` |
| Pinned model disabled while waiting (session-pool) | `packages/session-pool/tests/server/launch.test.ts:967` |
| Pinned model is gone (session-pool) | `packages/session-pool/tests/server/launch.test.ts:851` |
| Successor keeps the pin (session-pool) | `packages/session-pool/tests/server/recovery.test.ts:556` |
| Rest and reattach (session-pool) | `packages/session-pool/tests/server/resting.test.ts:48` |
| Restart leaves it resting (session-pool) | `packages/session-pool/tests/server/resting.test.ts:86` |
| Input waits for the reattach (session-pool) | `packages/session-pool/tests/server/resting.test.ts:96` |
| Reattach fails (session-pool) | `packages/session-pool/tests/server/resting.test.ts:107` |
| Round five on a flagged model (session-pool) | `packages/session-pool/tests/server/fix-round-effort.test.ts:47` |
| Listener may use the session (session-pool) | `packages/session-pool/tests/server/pool-listeners.test.ts:40` |
| No model for the role (session-pool) | `packages/session-pool/tests/server/pool-listeners.test.ts:135` |
| No model while the pool is busy (session-pool) | `packages/session-pool/tests/server/pool-listeners.test.ts:226` |
| Eligible models that cannot be used (session-pool) | `packages/session-pool/tests/server/pool-listeners.test.ts:158` |
| Unusable while another model is busy (session-pool) | `packages/session-pool/tests/server/pool-listeners.test.ts:171` |
| Full slots are not a block (session-pool) | `packages/session-pool/tests/server/pool-listeners.test.ts:212` |
| Waiting for the recovery (session-pool) | `packages/session-pool/tests/server/recovery.test.ts:319` |
| Interrupt is told apart from a close (session-pool) | `packages/session-pool/tests/server/lifecycle.test.ts:108` |
| Cut turn continues (session-pool) | `packages/session-pool/tests/server/cut-turn.test.ts:85` |
| Idle session is left alone (session-pool) | `packages/session-pool/tests/server/cut-turn.test.ts:124` |
| Open is idempotent per generation (session-pool) | `packages/session-pool/tests/server/open.test.ts:16` |
| Orchestrator is refused (session-pool) | `packages/session-pool/tests/server/open.test.ts:38` |
| Brief is stored bounded (session-pool) | `packages/session-pool/tests/server/open.test.ts:23` |
| Caller chooses the id (session-pool) | `packages/session-pool/tests/server/open.test.ts:44` |
| Decider picks the model (session-pool) | `packages/session-pool/tests/server/launch.test.ts:37` |
| Decision is linked to the session (session-pool) | `packages/session-pool/tests/server/launch.test.ts:101` |
| Every decider fails (session-pool) | `packages/session-pool/tests/server/launch.test.ts:121` |
| No candidate keeps the session pending (session-pool) | `packages/session-pool/tests/server/launch.test.ts:129` |
| Effort is clamped (session-pool) | `packages/session-pool/tests/server/launch.test.ts:243` |
| Unknown agent is not offered for a reviewer (session-pool) | `packages/session-pool/tests/server/launch.test.ts:317` |
| Only unknown agents keep a reviewer pending (session-pool) | `packages/session-pool/tests/server/launch.test.ts:343` |
| Unknown agent still serves writing roles (session-pool) | `packages/session-pool/tests/server/launch.test.ts:354` |
| Next decision uses the changed independence setting (session-pool) | `packages/session-pool/tests/server/launch.test.ts:633` |
| Failed setting read counts as off (session-pool) | `packages/session-pool/tests/server/launch.test.ts:652` |
| Rules fallback honours the setting (session-pool) | `packages/session-pool/tests/server/launch.test.ts:669` |
| Launch request carries the brief and facts (session-pool) | `packages/session-pool/tests/server/launch.test.ts:51` |
| Each candidate carries its own efforts (session-pool) | `packages/session-pool/tests/server/launch.test.ts:256` |
| Launch without a brief (session-pool) | `packages/session-pool/tests/server/launch.test.ts:94` |
| Launch sends the derived signal (session-pool) | `packages/session-pool/tests/server/launch.test.ts:542` |
| Rules fallback sees the risk (session-pool) | `packages/session-pool/tests/server/launch.test.ts:594` |
| Host without a sandbox keeps a reviewer pending (session-pool) | `packages/session-pool/tests/server/launch.test.ts:380` |
| Host without a sandbox still runs writing roles (session-pool) | `packages/session-pool/tests/server/launch.test.ts:395` |
| Attempt history is sent (session-pool) | `packages/session-pool/tests/server/launch.test.ts:76` |
| Milestone waits for the turn boundary (session-pool) | `packages/session-pool/tests/server/milestones.test.ts:68` |
| Flagged model is never changed (session-pool) | `packages/session-pool/tests/server/milestones.test.ts:105` |
| Chat message never asks (session-pool) | `packages/session-pool/tests/server/effort-batch.test.ts:169` |
| Chat trigger is delivered at once and decided at the step boundary (session-pool) | `packages/session-pool/tests/server/effort-batch.test.ts:124` |
| Triggers of one step make one request (session-pool) | `packages/session-pool/tests/server/effort-batch.test.ts:137` |
| Triggers during a running decision wait for the next boundary (session-pool) | `packages/session-pool/tests/server/effort-batch.test.ts:149` |
| Milestone absorbs pending triggers (session-pool) | `packages/session-pool/tests/server/milestones.test.ts:184` |
| Idle session decides at the first boundary of its turn (session-pool) | `packages/session-pool/tests/server/effort-batch.test.ts:248` |
| Failed batch keeps the effort (session-pool) | `packages/session-pool/tests/server/effort-batch.test.ts:264` |
| Subagent triggers are settled as kept (session-pool) | `packages/session-pool/tests/server/effort-batch.test.ts:276` |
| Repeated trigger id makes no request (session-pool) | `packages/session-pool/tests/server/effort-batch.test.ts:295` |
| Undecided trigger after a restart (session-pool) | `packages/session-pool/tests/server/recovery.test.ts:642` |
| Same effort sends nothing (session-pool) | `packages/session-pool/tests/server/effort-batch.test.ts:363` |
| Cache loss is measured (session-pool) | `packages/session-pool/tests/server/milestones.test.ts:146` |
| Turn records usage (session-pool) | `packages/session-pool/tests/server/updates.test.ts:22` |
| Implementer usage names its unit (session-pool) | `packages/session-pool/tests/server/updates.test.ts:44` |
| Created and failed sessions publish events (session-pool) | `packages/session-pool/tests/server/launch.test.ts:276` |
| Agent exits (session-pool) | `packages/session-pool/tests/server/updates.test.ts:62` |
| Commit records message and trailers (domain-contracts) | `packages/contracts/tests/testing/git.ts:219` |
| Nothing to commit (domain-contracts) | `packages/contracts/tests/testing/git.ts:235` |
| Dirty status lists changed paths (domain-contracts) | `packages/contracts/tests/testing/git.ts:242` |
| Ancestry is reported (domain-contracts) | `packages/contracts/tests/testing/git.ts:252` |
| Merge base after a merge (domain-contracts) | `packages/contracts/tests/testing/git.ts:262` |
| Diff size (domain-contracts) | `packages/contracts/tests/testing/git.ts:281` |
| Diff of a commit with itself (domain-contracts) | `packages/contracts/tests/testing/git.ts:310` |
| Amendment approved during a finish (units-and-evidence) | `packages/units/tests/server/evidence-commands.test.ts:554` |
| Finding closed during its fix (units-and-evidence) | `packages/units/tests/server/evidence-commands.test.ts:224` |
| Leftover worktree is still removed (units-and-evidence) | `packages/units/tests/server/evidence-commands.test.ts:240` |
| Cancelled after the merge (units-and-evidence) | `packages/units/tests/server/evidence-commands.test.ts:575` |
| Finishing with uncommitted changes is refused (units-and-evidence) | `packages/units/tests/server/evidence-commands.test.ts:143` |
| Missing trailer (units-and-evidence) | `packages/units/tests/server/evidence-commands.test.ts:158` |
| Merged-in commits are not the unit's (units-and-evidence) | `packages/units/tests/server/evidence-commands.test.ts:174` |
| Conflict resolved by a merge only (units-and-evidence) | `packages/units/tests/server/evidence-commands.test.ts:183` |
| Evidence repeated after an environment failure (units-and-evidence) | `packages/units/tests/server/evidence-commands.test.ts:662` |
| Round cancelled (review-findings) | `packages/reviews/tests/server/findings.test.ts:178` |
| Cancelled round is closed for good (review-findings) | `packages/reviews/tests/server/findings.test.ts:204` |
| A minor finding blocks the next round (review-findings) | `packages/reviews/tests/domain/rounds.test.ts:58` |
| Cancelled round lets the next one open (review-findings) | `packages/reviews/tests/domain/rounds.test.ts:29` |
| Findings of a cancelled round still block (review-findings) | `packages/reviews/tests/domain/rounds.test.ts:33` |
| Fourth round raises Stuck (review-findings) | `packages/reviews/tests/server/rounds.test.ts:101` |
| Continue restarts the budget (review-findings) | `packages/reviews/tests/server/rounds.test.ts:138` |
| Another answer keeps the cap (review-findings) | `packages/reviews/tests/server/rounds.test.ts:149` |
| Cancelled round is not counted (review-findings) | `packages/reviews/tests/domain/rounds.test.ts:42` |
| New commit makes the review stale (review-findings) | `packages/reviews/tests/domain/clean.test.ts:60` |
| Findings of an earlier iteration still count (review-findings) | `packages/reviews/tests/domain/clean.test.ts:81` |
| Cancelled review is not a review (review-findings) | `packages/reviews/tests/domain/clean.test.ts:40` |
| Gate sees dispositions (review-findings) | `packages/reviews/tests/server/adapters.test.ts:85` |
| A running review blocks the gate (review-findings) | `packages/reviews/tests/server/adapters.test.ts:100` |
| Open unit round is not clean (review-findings) | `packages/reviews/tests/server/adapters.test.ts:143` |
| Whole-change finding reopens the unit (review-findings) | `packages/reviews/tests/server/adapters.test.ts:183` |
| Cancelled unit round leaves the earlier result (review-findings) | `packages/reviews/tests/server/adapters.test.ts:164` |
| Domain stays pure (fix-loop) | `tests/repo/fix-loop-guard.test.ts:58` |
| Migrations create the tables (fix-loop) | `packages/fix-loop/tests/store/fix-loop-repository.test.ts:85` |
| Round follows the receipts (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts:87` |
| Budget restart (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts:100` |
| Unit dispatched (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts:7` |
| Refusals store nothing (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts:24` |
| Stuck unit raises its request (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts:58` |
| Reopened unit (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts:65` |
| Green before any work (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts:110` |
| Environment repaired (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts:121` |
| Contract changed after the start receipt (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts:143` |
| Stopped during the start receipt (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts:162` |
| Paused between rounds (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts:193` |
| Five red rounds (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts:212` |
| Model without max (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts:247`, `packages/session-pool/tests/server/fix-round-effort.test.ts:55` |
| Larger budget of a pack (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts:271` |
| Round four without a session (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts:284` |
| Round four dispatched again (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts:310` |
| Round four knows the history (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts:330` |
| Implementer dies in round 2 (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts:357` |
| Round four session dies in round five (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts:375` |
| Repeated deaths halt (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts:393` |
| Successor of a starting session is kept (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts:406` |
| Resumed round (fix-loop) | `packages/fix-loop/tests/server/task-text.test.ts:38` |
| Fresh owner (fix-loop) | `packages/fix-loop/tests/server/task-text.test.ts:44` |
| Merge conflict (fix-loop) | `packages/fix-loop/tests/server/task-text.test.ts:76` |
| Agent text stays data (fix-loop) | `packages/fix-loop/tests/server/task-text.test.ts:86` |
| Brief of a retry (fix-loop) | `packages/fix-loop/tests/server/start-round.test.ts:451` |
| Report leads to the finish (fix-loop) | `packages/fix-loop/tests/server/reports.test.ts:6` |
| Note waiting at the turn end (fix-loop) | `packages/fix-loop/tests/server/reports.test.ts:18` |
| Dirty worktree is refused at once (fix-loop) | `packages/fix-loop/tests/server/reports.test.ts:31` |
| Late report (fix-loop) | `packages/fix-loop/tests/server/reports.test.ts:42` |
| Red round continues by itself (fix-loop) | `packages/fix-loop/tests/server/finish-round.test.ts:28` |
| Green ends the loop with an open finding (fix-loop) | `packages/fix-loop/tests/server/finish-round.test.ts:38` |
| After the last round (fix-loop) | `packages/fix-loop/tests/server/finish-round.test.ts:62` |
| Missing trailer costs no round (fix-loop) | `packages/fix-loop/tests/server/finish-round.test.ts:76` |
| Dirty change worktree halts (fix-loop) | `packages/fix-loop/tests/server/finish-round.test.ts:105` |
| Verify cannot run after the merge (fix-loop) | `packages/fix-loop/tests/server/finish-round.test.ts:118` |
| Two units finish together (fix-loop) | `packages/fix-loop/tests/server/finish-round.test.ts:136` |
| Dispatched again after silence (fix-loop) | `packages/fix-loop/tests/server/reports.test.ts:117` |
| Reminder, then halt (fix-loop) | `packages/fix-loop/tests/server/reports.test.ts:77` |
| Waiting for an answer is not silence (fix-loop) | `packages/fix-loop/tests/server/messages.test.ts:7` |
| Question without a main session (fix-loop) | `packages/fix-loop/tests/server/reports.test.ts:91` |
| Answer clears the wait (fix-loop) | `packages/fix-loop/tests/server/messages.test.ts:21` |
| Return to define (fix-loop) | `packages/fix-loop/tests/server/stops.test.ts:46` |
| Only the amended unit stops (fix-loop) | `packages/fix-loop/tests/server/stops.test.ts:58` |
| Amendment during a finish (fix-loop) | `packages/fix-loop/tests/server/stops.test.ts:87` |
| Changed unit loses its resting session (fix-loop) | `packages/fix-loop/tests/server/stops.test.ts:112` |
| Interrupt halts the loop (fix-loop) | `packages/fix-loop/tests/server/stops.test.ts:137` |
| Stopped while its finish waits (fix-loop) | `packages/fix-loop/tests/server/stops.test.ts:162` |
| One session closed (fix-loop) | `packages/fix-loop/tests/server/stops.test.ts:187` |
| Left and re-entered during a finish (fix-loop) | `packages/fix-loop/tests/server/stops.test.ts:228` |
| Dispatch after a stop (fix-loop) | `packages/fix-loop/tests/server/stops.test.ts:294` |
| Idle main agent is woken once (fix-loop) | `packages/fix-loop/tests/server/messages.test.ts:54` |
| Uncommitted work of a stopped implementer (fix-loop) | `packages/fix-loop/tests/server/stops.test.ts:68` |
| Replaced main session (fix-loop) | `packages/fix-loop/tests/server/messages.test.ts:67` |
| Whole-change review (fix-loop) | `packages/fix-loop/tests/server/dispatch-reviewer.test.ts:27`, `packages/session-pool/tests/server/assemble.test.ts:135` |
| Performance persona (fix-loop) | `packages/fix-loop/tests/server/dispatch-reviewer.test.ts:63` |
| Round refused (fix-loop) | `packages/fix-loop/tests/server/dispatch-reviewer.test.ts:88` |
| Session cannot be opened (fix-loop) | `packages/fix-loop/tests/server/dispatch-reviewer.test.ts:104` |
| First review range (fix-loop) | `packages/fix-loop/tests/server/dispatch-reviewer.test.ts:215` |
| Re-review is scoped and fresh (fix-loop) | `packages/fix-loop/tests/server/dispatch-reviewer.test.ts:241` |
| Cancelled round is not the base (fix-loop) | `packages/fix-loop/tests/server/dispatch-reviewer.test.ts:271` |
| Review of an earlier phase is not the base (fix-loop) | `packages/fix-loop/tests/server/dispatch-reviewer.test.ts:258` |
| Verifier for a finding (fix-loop) | `packages/fix-loop/tests/server/dispatch-verifier.test.ts:19` |
| Closed finding (fix-loop) | `packages/fix-loop/tests/server/dispatch-verifier.test.ts:62` |
| Review completed (fix-loop) | `packages/fix-loop/tests/server/review-steps.test.ts:66` |
| Reviewer dies (fix-loop) | `packages/fix-loop/tests/server/review-steps.test.ts:77` |
| Verdicts given (fix-loop) | `packages/fix-loop/tests/server/review-steps.test.ts:105` |
| Finding closed before its verdict (fix-loop) | `packages/fix-loop/tests/server/review-steps.test.ts:120` |
| Reviewer goes silent (fix-loop) | `packages/fix-loop/tests/server/review-steps.test.ts:151` |
| Return from review (fix-loop) | `packages/fix-loop/tests/server/review-steps.test.ts:324` |
| No implementer model (fix-loop) | `packages/fix-loop/tests/server/stops.test.ts:360` |
| No sandbox for a reviewer (fix-loop) | `packages/fix-loop/tests/server/review-steps.test.ts:428` |
| Stop between a red finish and the next round (fix-loop) | `packages/fix-loop/tests/server/resume.test.ts:26` |
| Stop during Verify (fix-loop) | `packages/fix-loop/tests/server/resume.test.ts:42` |
| Stop before the task was delivered (fix-loop) | `packages/fix-loop/tests/server/resume.test.ts:62` |
| Stop between the report and the finish (fix-loop) | `packages/fix-loop/tests/server/resume.test.ts:95` |
| Close missed before the stop of the app (fix-loop) | `packages/fix-loop/tests/server/resume.test.ts:108` |
| Cut turn of a reported implementer (fix-loop) | `packages/fix-loop/tests/server/resume.test.ts:119` |
| Command during the start (fix-loop) | `packages/fix-loop/tests/server/resume.test.ts:145` |
| Missed stop (fix-loop) | `packages/fix-loop/tests/server/resume.test.ts:162` |
| Implementer was silent at the stop (fix-loop) | `packages/fix-loop/tests/server/resume.test.ts:191` |
| Half-opened review (fix-loop) | `packages/fix-loop/tests/server/review-steps.test.ts:458` |
| Transient failure (fix-loop) | `packages/fix-loop/tests/server/tracing.test.ts:7` |
| Lasting failure (fix-loop) | `packages/fix-loop/tests/server/tracing.test.ts:21` |
| Attempts of a stuck unit (fix-loop) | `packages/fix-loop/tests/server/tracing.test.ts:39` |
| Halt is traced (fix-loop) | `packages/fix-loop/tests/server/tracing.test.ts:59` |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions D1 to D20 match the code
- [x] Contracts in plan.md, with the deviations recorded in apply.md as the expected state, match the code: types, ports, service and pool signatures, input keys, task ids, effects and tables

**Drift warnings** (non-blocking): None.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

**Commit range**: `388bd0b2..afa851d1`

`origin/main` is one commit ahead (`ba9328f9`, #362). It merges without a conflict; the merged result was not tested.

---

## Issues

The warnings of iteration 1 are resolved: review ranges stay inside one phase, and the deferred limitations are tracked in #368 and #369.

**CRITICAL**: none.

**WARNING**
1. Closing a finding while its fix round runs strands the round's commits. `done` comes before `running` in `packages/units/src/domain/status.ts:73`, so `finish` answers `unit-not-running` and a new `start` answers `unit-done` (reproduced on the units service with fakes). The build halts and the main agent is told, and the branch keeps the commits, but livespec has no way left to merge them. The status order predates this change; before D20 the branch was deleted. Recommendation: a separate change of `units-and-evidence` that lets a unit with an open start receipt finish, before #40 gives agents `close_findings` and `dispatch_subagent`. Not tracked yet.

**SUGGESTION**
1. `packages/fix-loop/tests/server/start-round.test.ts:87` ("Round follows the receipts") does not assert the round of `unit.attempt-finished`. Assert it in the test through the app.
2. `reviewsOfChange` (`packages/fix-loop/src/server/ports.ts:153`) is used by tests only. Settle it with #369.
3. `packages/fix-loop/src/server/deliver-task.ts` `raiseEffort` goes on after `session-busy` as after a refusal, so round 5 could run below `max` when the resumed session is already busy with a queued note. Read in the code, not reproduced. Reproduce it first; if it holds, wait until the session is quiet and retry.

**Not verified**: the loop with a real agent, and end to end through a UI or CLI. Nothing calls the service until #40.

---

## Overall Decision

- [ ] PASS
- [x] PASS_WITH_WARNINGS: proceed, noting warning 1, which needs an issue
- [ ] FAIL

**Next step**: open the issue of warning 1, then run `/opsx-continue` in this worktree to finalize, then `/opsx-archive`.
