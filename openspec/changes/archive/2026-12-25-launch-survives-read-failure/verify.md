# Verification Report

**Change**: `launch-survives-read-failure`
**Verified at**: `2026-12-25 15:29`
**Iteration**: `1`
**Verifier**: parent session (test runs, cross-checks) with `superspec.verifier` (independent evidence)

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

**Result**:

```text
Change 'launch-survives-read-failure' is valid
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked, or each open box has a recorded reason

3 of 3 ticked. The full check of task 1.3 was run again here, see section 4.

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- REMOVED: not applicable, none
- RENAMED: not applicable, none

Paths are under `packages/session-pool/src/server/`.

| Requirement | Operation | Status | Evidence (file:line) or reason |
|---|---|---|---|
| Failed attempt keeps the request | ADDED | Pass | `scheduler.ts:51-62` returns `waiting` on a throw; `scheduler.ts:83-87` removes only other outcomes; the slot of a wake is released in the `finally` of `wake.ts` |
| Failed attempts do not loop | ADDED | Pass | one attempt per pass: `scheduler.ts:67,82`; another pass only after a finished request or a new `run`: `scheduler.ts:108-118`; log fields: `scheduler.ts:55-59`; stop removes the request: `ending.ts:22` |
| Launch failure after its slot is final | ADDED | Pass | `launchSession` in `launch.ts` turns a throw after the slot into a failure, `failLaunch` ends the session as `failed` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test
- [x] The project test command was run fresh in this step

**Test command**: `task check`
**Result**: exit 0; 10844 pass, 0 fail, 4 skip (opt-in smoke tests of real agents)

| Other fresh runs | Exit | Result |
|---|---|---|
| `task test:os` | 0 | 35 pass, 0 fail, 2 skip (Linux only or not applicable on macOS) |
| `task e2e` (strict replay) | 0 | technical 227 passed, journeys 216 passed |
| `bun test packages/session-pool` (verifier) | 0 | 1113 pass, 0 fail, 4 skip |
| `failed-attempt.test.ts` | 0 | 9 pass, 0 fail |
| `failed-attempt.test.ts` with `scheduler.ts` of `e9d8a893` | 1 | 7 fail, 2 pass: the tests catch the fault; the 2 guard behaviour that did not change |

All tests are in `packages/session-pool/tests/server/failed-attempt.test.ts` and have the name of their scenario.

| Scenario | Test |
|---|---|
| Settings read fails once | line 71 |
| Offer read fails once | line 76 |
| Decided launch survives a failed read | line 84 |
| Wake survives a failed slot request | line 103 |
| Wake survives a failure after its slot | line 118 |
| Lasting failure is tried once per run | line 145 |
| Failed request does not hold up the others | line 186 |
| Stopped session is not tried again | line 159, see S1 |
| Failure after the slot ends the launch | line 171 |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

- D1: `serve` is the only production code changed (`git diff e9d8a893..e64dac3d`).
- D2: `pass` and `loop` are unchanged.
- D3: the warning carries `error: errorName(error)` and no message.
- Contracts "None" and Contract deviations "none": `ServeOutcome` and every signature are unchanged.

**Drift warnings** (non-blocking): None

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean (before this report was written)

**Commit range**: `e9d8a893..65036c6b` (code: `e64dac3d`)

---

## Issues

**CRITICAL**: none

**WARNING**: none

**SUGGESTION**

- **S1. "Stopped session is not tried again" does not guard the removal itself** (`failed-attempt.test.ts:167`). It counts settings reads; a request wrongly kept after the stop would be dropped by the state check in `launch.ts` before any such read. The scenario's outcome is proven, and that state check also protects the user. Recommendation: leave it; count `repo.find` calls when `cancel` or the state check is next changed.

## Limits

- The failures are injected into the real pool over scripted ports. No failing database or agent was used end to end, because no user action can cause one.
- Failures reported without a throw are out of scope and tracked in #418.
- `origin/main` is one commit ahead (#415); it does not touch `packages/session-pool`. These runs do not include it.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting: suggestion S1 only; no critical issue and no warning
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**:

Run `/opsx-continue` in this worktree to create the finalize artifact, then `/opsx-archive`.
