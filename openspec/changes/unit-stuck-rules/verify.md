# Verification Report

**Change**: `unit-stuck-rules`
**Verified at**: `2026-12-24T19:23:25Z`
**Iteration**: `1`
**Verifier**: `superspec.verifier` (evidence for checks 3 to 5); the parent ran checks 1, 2 and 6 and the full gate, and checked by script that every scenario is listed and every cited line is a test

---

## 1. Structural Validation (`openspec validate unit-stuck-rules`)

- [x] The command passes for this change

**Result**: exit 0

```text
Change 'unit-stuck-rules' is valid
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 19 of 19

---

## 3. Requirement Evidence

- [x] ADDED: 7 of 7 have implementation evidence
- [x] MODIFIED: 13 of 13 have implementation evidence
- REMOVED, RENAMED: `Not applicable`, there are none

`U` = `packages/units/src`, `S` = `packages/store/src`, `FL` = `packages/fix-loop/src/server`, `A` = `apps/web/src/lib/server/composition`.

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| End of a stuck episode | ADDED | Pass | `U/domain/stuck.ts:13`, `U/domain/stuck.ts:27`, `U/server/run-command.ts:176`, `U/domain/plan.ts:85` |
| Check for ended stuck episodes | ADDED | Pass, see W2 | `U/server/lifecycle.ts:40`, `U/server/stuck-episodes.ts:48`, `U/server/resume-answers.ts:144` |
| New stuck episode | ADDED | Pass, see W1 | `U/domain/stuck.ts:6`, `U/domain/stuck.ts:58`, `U/server/stuck-requests.ts:31` |
| Start of a changed contract | ADDED | Pass | `U/server/evidence-commands.ts:92` |
| Finding opened during a finish | ADDED | Pass | `U/server/evidence-commands.ts:119`, `U/domain/evidence.ts:238` |
| Unit amendments | MODIFIED | Pass, see W1 | `U/domain/amend.ts:120`, `U/domain/amend.ts:126` |
| Clean worktree and unit trailer | MODIFIED | Pass | `U/domain/evidence.ts:177`, `U/server/finish-effects.ts` (`checkWorktrees`) |
| Fix-loop budget | MODIFIED | Pass | `U/domain/evidence.ts:278`, `U/server/evidence-commands.ts:138` |
| Units changed event | MODIFIED | Pass | `U/server/run-command.ts:126` |
| Missed request answers are applied | MODIFIED | Pass | `U/server/resume-answers.ts:111` |
| Recovery skips what is not waiting | MODIFIED | Pass | `U/server/resume-answers.ts:44`, `U/server/stuck-episodes.ts:9` |
| Failed request answers are retried | MODIFIED | Pass | `U/server/resume-answers.ts:98`, `U/server/resume-answers.ts:121`, `A/unit-requests.ts:176` |
| Rearming an effect | ADDED | Pass | `S/outbox/enqueue.ts:82` |
| Rearming a running effect | ADDED | Pass | `S/outbox/effect-queue.ts:45`, `S/outbox/effect-queue.ts:71` |
| Transaction helper with event collection | MODIFIED | Pass | `S/transaction.ts:54`, `S/transaction.ts:79` |
| Effect dispatch after commit | MODIFIED | Pass | `S/outbox/effect-queue.ts:16`, `S/outbox/effect-runner.ts:122` |
| Effect retries and failure reporting | MODIFIED | Pass | `S/outbox/effect-queue.ts:71`, `S/outbox/effect-runner.ts:100` |
| Commit listeners | MODIFIED | Pass | `S/transaction.ts:87` |
| Messages to the main agent | MODIFIED | Pass | `FL/message-text.ts:39`, `FL/message-text.ts:56`, `FL/build-end.ts:125` |
| Units answer recovery wiring | MODIFIED | Pass | `A/wire-units.ts:101`, `A/wire-units.ts:154`, `A/compose.ts:386`, `A/unit-requests.ts:155` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test: 98 of 98, three of them asserted only in part
- [x] The project test command was run fresh in this step

**Test command**: `task check` (lint, unit, Rust and Go tests, web build) on `cc26089e`
**Result**: exit 0 in the only run; 10243 unit tests pass, 4 skipped (opt-in smoke tests with real agents), 0 fail; Rust 268 pass, 3 ignored, 0 fail; lint and types pass. The load average was about 155 to 180 on this machine.

Two parts of that run came from a cache: the Go test (`(cached)`) and the web build, which was up to date. The web build was therefore repeated with `task build:web --force`: exit 0. The change touches no Go file.

The verifier also ran the 24 test files the scenarios map to, one at a time: 449 pass, 0 fail.

Test files: `AR` = `tests/web/composition/answer-recovery.test.ts`, `CF` = `tests/web/composition/fix-loop.test.ts`, `RU` = `tests/web/composition/requests-in-unit.test.ts`, `MS` = `packages/fix-loop/tests/server/messages.test.ts`, `SP` = `packages/fix-loop/tests/server/stops.test.ts`, `FR` = `packages/fix-loop/tests/server/finish-round.test.ts`, `EQ` = `packages/store/tests/outbox/enqueue.test.ts`, `ER` = `packages/store/tests/outbox/effect-runner.test.ts`, `BO` = `packages/store/tests/outbox/backoff.test.ts`, `TX` = `packages/store/tests/transaction.test.ts`, `CL` = `packages/store/tests/commit-listeners.test.ts`, `SE` = `packages/units/tests/server/stuck-episodes.test.ts`, `RA` = `packages/units/tests/server/resume-answers.test.ts`, `EC` = `packages/units/tests/server/evidence-commands.test.ts`, `LC` = `packages/units/tests/server/lifecycle.test.ts`, `AM` = `packages/units/tests/server/amendments.test.ts`, `RC` = `packages/units/tests/server/run-command.test.ts`.

| Scenario | Test | Asserted THENs |
|---|---|---|
| Stuck answer missed before a stop is applied at start | AR:88 | all |
| Budget restarts before the answer is replayed | AR:259 | all |
| New finding after an ended stuck episode | CF:425 | all |
| Unreadable request row at start | AR:182 | all |
| Idle main agent is woken once | MS:54 | all |
| Uncommitted work of a stopped implementer | CF:395 | all |
| Replaced main session | MS:67 | all |
| Green last round with an open finding | FR:99 | all |
| Unknown key is stored | EQ:116 | all |
| Finished effect runs again | ER:318 | all |
| Pending effect keeps its schedule | EQ:129 | all |
| Rolled-back rearm changes nothing | TX:134 | all |
| Effect rearmed while it runs | ER:272 | all |
| Running effect fails after it was rearmed | ER:284 | all |
| Committed work returns events | TX:69 | all |
| Committed work returns app events separately | TX:263 | part: the domain event is checked by count only |
| Committed work lists its new effects | TX:81 | all |
| Rolled-back work discards writes and events | TX:100 | all |
| Rolled-back work publishes no app event | TX:273 | all |
| Committed app event reaches its subscriber | TX:287 | all |
| App events do not reach projectors | TX:297 | all |
| Channels cannot be mixed up | TX:307 | all |
| Projectors run before commit | TX:176 | all |
| Failing projector rolls back the unit | TX:191 | all |
| No events, no projector call | TX:212 | all |
| Attaching twice appends | TX:222 | all |
| Projectors are per handle | TX:233 | all |
| Committed work lists its rearmed effects | TX:121 | all |
| Committed effect is performed once | ER:61 | all |
| Due effects run one at a time in order | ER:73 | all |
| Interrupted effect is resumed | ER:101 | all |
| Effect not yet due is left alone | ER:86 | all |
| Failing effect is retried with backoff | ER:136 | all |
| Backoff delay is capped | BO:16 | all |
| Effect is reported after three failures in a row | ER:167 | all |
| Effect without a handler is surfaced | ER:189 | all |
| Listener receives the new effects after commit | CL:28 | all |
| No new effect, no call | CL:52 | all |
| Throwing listener does not fail the unit | CL:68 | all |
| Listeners run in attach order | CL:117 | all |
| Detached listener is not called | CL:129 | all |
| Listeners are per handle | CL:140 | all |
| Listener receives a rearmed effect | CL:154 | all |
| Another open finding keeps the request | SE:123 | all |
| Finding closed while the request is raised | SE:218 | all |
| Stuck unit left out of a rewritten plan | SE:140 | all |
| Failed check is retried | RA:400 | all |
| Unit stuck again gets a new request | SE:85 | all |
| Stuck again after stop | SE:100 | all |
| Unit that stays stuck is not asked again | SE:110 | all |
| Continue for a unit that is not stuck | SE:131 | all |
| Amendment approved during a start | EC:209 | part: that the next start is a first start is not shown, its run is red |
| Round without a commit | EC:767 | all |
| Round with a commit | EC:781 | all |
| Last round with a commit | EC:787 | all |
| Earlier commit merged without a new one | EC:797 | all |
| Approved edit changes the lock | LC:178 | all |
| Unapproved amendment changes nothing | LC:210 | all |
| Dropping a dependency is refused | AM:95 | all |
| Failed amendment leaves no request | RU:99 | all |
| Failed amendment request stores nothing | AM:84 | all |
| Refused on the reloaded plan | AM:146 | all |
| Applied amendment ends the stuck episode | SE:167 | all |
| Finishing with uncommitted changes is refused | EC:225 | all |
| Missing trailer | EC:240 | all |
| Merged-in commits are not the unit's | EC:256 | all |
| Conflict resolved by a merge only | EC:265 | all |
| Evidence repeated after an environment failure | EC:715 | all |
| Round without a commit after its finding was closed | EC:870 | all |
| Red round without a commit | EC:886 | all |
| Commit of an earlier red round | EC:897 | all |
| No commit while a finding is open | EC:918 | all |
| Five red rounds raise Stuck | EC:478 | all |
| Continue restarts the budget | LC:243 | all |
| Last round is stored with its Stuck request | EC:498 | part: the receipt is not asserted here; EC:478 asserts the stored id |
| Failed Stuck request records no round | EC:509 | all |
| Failed receipt leaves no Stuck request | RU:99 | all |
| Finding after a green last round raises Stuck on the next start | EC:541 | all |
| Failed raise keeps the refusal | EC:561 | all |
| Green last round with its finding still open | EC:813 | all |
| Contract changed after a green last round | EC:826 | all |
| Write publishes the version | RC:276 | all |
| Missing Stuck request publishes once | EC:551 | all |
| End of an episode publishes once | SE:233 | all |
| Missed continue restarts the budget at the next start | RA:82 | all |
| Applying twice restarts once | RA:96 | all |
| Missed amendment answers are applied | RA:134 | all |
| Stop, withdrawal and open requests change nothing | RA:157 | all |
| Missed end of an episode | RA:358 | all |
| Answer of an earlier episode | RA:382 | all |
| Closed change is left alone | RA:171 | all |
| Unknown request is skipped | RA:240 | all |
| Failed handler is applied without a restart | RA:257 | all |
| One failing answer does not stop the others | RA:274 | all |
| Unreadable outcomes do not stop the start | RA:200 | all |
| One unreadable request does not stop the others | RA:301 | all |
| Repeated starts add no effect | RA:318 | all |
| Failure while the effect runs | RA:332 | all |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code: D1 to D12
- [x] Contracts in plan.md match the code; apply.md records no deviation

| Contract | Result | Compared with |
|---|---|---|
| `rearmEffect` (not exported from the package root) | matched | `S/outbox/enqueue.ts:82`, `S/index.ts` |
| `UnitOfWork.rearmEffect` | matched | `S/transaction.ts:79` |
| `TransactResult.enqueuedEffects` | matched | `S/transaction.ts:54` |
| `EffectCommand<P, E, F, V>` | matched | `U/server/run-command.ts:78` |
| `UnitRequestOpener.withdrawStuck` | matched | `U/server/ports.ts`, `A/unit-requests.ts:155` |
| `RequestAnswers.outcomes`, `RequestOutcomes` | matched | `U/server/ports.ts`, `A/unit-requests.ts:176` |
| `stuckKey`, `decideEpisodeEnd`, `detachedRequests` | matched | `U/domain/stuck.ts:6`, `:13`, `:27` |
| `endStuckEpisodes` | matched | `U/server/stuck-episodes.ts:48` |
| `checkEpisodesOrDefer` | matched | `U/server/resume-answers.ts:144` |
| `BuildEnd` | matched | `FL/message-text.ts:8` |
| `UnitsErrorCode` unchanged | matched | `U/domain/unit.ts` is not in the diff |

**Drift warnings** (non-blocking): W1 and W2 below.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean (before this report was written)

**Commit range**: `66989bed..cc26089e` (implementation up to `c6ec901f`, then the apply receipt)

---

## Issues

### CRITICAL

None.

### WARNING

- **W1. The spec does not say that every applied edit gives up the Stuck request.** Since the fix of the final review, `U/domain/amend.ts:126` detaches the request also when the unit is no longer stuck. "Unit amendments" names only stuck units, and "New stuck episode" says a unit keeps its request when the end of its episode was not recorded. The code is right: otherwise the user is not asked again. It is tested in `stuck-episodes.test.ts:191`. **Recommendation:** before the archive, add the rule and a scenario to the delta spec, and the case to design D3.
- **W2. A failed check of a dropped unit is logged but not retried.** `units.resume` reads only units that are not dropped, while "Check for ended stuck episodes" says a failed check is retried. Only request ids stored before this change can be on a dropped unit. **Recommendation:** name this limit in the requirement.

### SUGGESTION

- **S1.** Three scenarios are asserted only in part (table above). For "Amendment approved during a start", let the next start run green and expect `green-at-start`. The other two are cosmetic.
- **S2.** A round without a new commit can merge the commit of an earlier red round and then lose its receipt. If a finding is open by the time it is repeated, it is refused with `no-commits` and that merge has no receipt until a round with a commit finishes. Found by reading, not reproduced. For a finding opened before the repeat this is the rule from before this change. **Recommendation:** no change here; record it if it is ever seen.
- **S3.** Wording: `proposal.md` leaves out that the `no-commits` refusal needs something left to fix, and lists only one of the changed docs; the Risks of `design.md` say the build halts after three refusals, while it halts at the fourth. **Recommendation:** correct them with W1.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting: W1 and W2 are gaps in the text of the delta spec, not in the code
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**:

Correct the delta spec for W1 and W2, and the wording of S3, with the user's approval, because `/opsx-archive` copies the delta spec into the main specs. Then run `/opsx-continue` in this worktree for the finalize artifact.
