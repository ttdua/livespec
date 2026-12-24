# Verification Report

**Change**: `finish-after-finding-closed`
**Verified at**: `2026-12-24T13:22:45Z`
**Iteration**: `1`
**Verifier**: `superspec.verifier` (evidence for checks 3 to 5); the parent ran checks 1, 2 and 6 and the full gate, and checked by script that every scenario is listed and every cited test exists

---

## 1. Structural Validation (`openspec validate finish-after-finding-closed`)

- [x] The command passes for this change

**Result**: exit 0

```text
Change 'finish-after-finding-closed' is valid
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 10 of 10

---

## 3. Requirement Evidence

- [x] MODIFIED: 5 of 5 have implementation evidence
- ADDED, REMOVED, RENAMED: `Not applicable`, there are none

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| Clean worktree and unit trailer (units-and-evidence) | MODIFIED | Pass | `packages/units/src/domain/evidence.ts:147`, `packages/units/src/domain/evidence.ts:171`, `packages/units/src/domain/evidence.ts:185`, `packages/units/src/server/finish-effects.ts:73` |
| Derived unit status (units-and-evidence) | MODIFIED | Pass | `packages/units/src/domain/status.ts:49`, `packages/units/src/domain/status.ts:77` |
| Worktree of a unit being fixed (units-and-evidence) | MODIFIED | Pass | `packages/units/src/server/worktree-cleanup.ts:23`, `packages/units/src/domain/status.ts:32` |
| Implementer task (fix-loop) | MODIFIED | Pass | `packages/fix-loop/src/server/task-text.ts:111`, `packages/fix-loop/src/domain/finish-result.ts:70`, `packages/fix-loop/src/server/unit-findings.ts:16`, `packages/fix-loop/src/server/deliver-task.ts:70` |
| Finishing a round (fix-loop) | MODIFIED | Pass | `packages/fix-loop/src/server/finish-round.ts:33`, `packages/fix-loop/src/server/finish-round.ts:135`, `packages/fix-loop/src/domain/finish-result.ts:26` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test: 36 of 36, two of them with a limit named in the table
- [x] The project test command was run fresh in this step

**Test command**: `task check` (lint, unit, Rust and Go tests, web build) on `17cfa3b6`

| Run | Exit | Result |
|---|---|---|
| 1 | 201 | 6 Rust tests of `crates/pi-acp/tests/config_options.rs` failed; the gate stopped, so the unit tests did not finish |
| 2 | 0 | 9601 unit tests pass, 4 skipped (opt-in smoke tests with real agents), 0 fail; Rust 268 pass, 3 ignored, 0 fail; lint, types and web build pass |

Every failure of run 1 has the same message: `pi --version` "timed out after 5s" (`crates/pi-acp/src/discovery.rs:25`). The load average was about 90 to 100 on 10 cores, from other work on the machine. The change edits nothing under `crates`, the Cargo files or `Taskfile.yml`. The six tests passed alone and again in run 2, both at a load of about 60. CPU starvation is therefore the likely cause; it was not proven.

Test files: `EC` = `packages/units/tests/server/evidence-commands.test.ts`, `ST` = `packages/units/tests/domain/status.test.ts`, `EV` = `packages/units/tests/domain/evidence.test.ts`, `RD` = `packages/units/tests/server/reads.test.ts`, `TT` = `packages/fix-loop/tests/server/task-text.test.ts`, `FR` = `packages/fix-loop/tests/server/finish-round.test.ts`, `APP` = `tests/web/composition/fix-loop.test.ts`.

| Scenario | Test |
|---|---|
| Finishing with uncommitted changes is refused | EC:179 |
| Missing trailer | EC:194 |
| Merged-in commits are not the unit's | EC:210; `tests/web/composition/units-adapters.test.ts:348` |
| Conflict resolved by a merge only | EC:219 |
| Evidence repeated after an environment failure | EC:693 |
| Round without a commit after its finding was closed | EC:730 |
| Red round without a commit | EC:746 |
| Commit of an earlier red round | EC:757 |
| No commit while a finding is open | EC:778 |
| Done needs a merged green receipt | ST:24 |
| Open finding of any severity keeps a unit from done | ST:37; RD:270 |
| Fix of a finding is a round | RD:281 |
| Reopened unit being fixed is running | ST:53 |
| Finding closed while its fix runs | EC:789; ST:59. Limit: asserts the issues of `exitIssues`, not the refusal of `nextPhase` |
| Dependent unit that already started | EC:806 |
| Commit finished after its finding was closed | EC:718 |
| Green last round | ST:69; EV:363 |
| Finding closed during its fix | EC:260; APP:282 |
| Leftover worktree is still removed | EC:271 |
| Contract changed back during a round | EC:818 |
| Resumed round | TT:49 |
| Fresh owner | TT:55 |
| Merge conflict | TT:87; FR:218 |
| Agent text stays data | TT:97 |
| Nothing left to fix | TT:112; FR:40 |
| Finding that waits for a decision | TT:118; FR:49 |
| Red round continues by itself | FR:75 |
| Green ends the loop with an open finding | FR:85. Limit: uses round 1 with a finding added during the build, not a fix round; predates this change |
| After the last round | FR:109; APP:183 |
| Missing trailer costs no round | FR:123 |
| Dirty change worktree halts | FR:152 |
| Verify cannot run after the merge | FR:165 |
| Two units finish together | FR:183 |
| Finding closed during the round | APP:302 |
| Finding closed and nothing committed | APP:312 |
| Halted build of a closed finding | FR:59 (`no-report`); APP:325 (`session-closed`) |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions D1 to D5 in design.md match the code
- [x] Contracts in plan.md match the code; apply.md records no deviation

| Contract | Result | Compared with |
|---|---|---|
| `UnitState` gains `review` | matched | `packages/units/src/domain/evidence.ts:33` |
| `FinishResults` loses `review` | matched | `packages/units/src/domain/evidence.ts:216` |
| `hasMergedFinish` exported | matched | `packages/units/src/domain/status.ts:46` |
| `UnitFindings`, `unitFindings`, `openFindings` unchanged | matched | `packages/fix-loop/src/server/unit-findings.ts` |
| `isBuiltForContract` | matched | `packages/fix-loop/src/domain/finish-result.ts:70` |
| `ImplementerTask` gains `keepsOpen` | matched | `packages/fix-loop/src/server/task-text.ts:36` |

None of them is exported from a package entry, as the plan says.

**Drift warnings**: None

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean before this report was written

**Commit range**: `962090f2..17cfa3b6`

---

## Issues

**CRITICAL**: none

**WARNING**
- W1. `task check` failed once in two runs, in Rust tests this change does not touch (see check 4). The pre-push hook runs the same tests, so it can block the push. Recommendation: push when the machine is less busy, and record the case in an issue next to #314 and #358; none names these tests.

**SUGGESTION**
- S1. A finding that arrives while a finish runs `Verify` is not seen by that finish: `packages/units/src/server/run-command.ts:251` reads the reviews once, before the effects. A round without a commit can then be recorded green although a finding is open again. Nothing is lost: the unit is `reopened`, but the round is used. On the last round, the Stuck request is raised by the next `start` instead of the finish. Found by reading, not reproduced. Finishes with commits already worked from the same snapshot. Recommendation: an issue, to do before a review can run while a unit of the same change finishes (#40).
- S2. The limits of two scenario tests named in check 4. Recommendation: extend them when those tests are next edited.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting: W1, a load-related failure outside this change in one of two gate runs
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**: run `/opsx-continue` in this worktree to create the finalize artifact, then `/opsx-archive`.
