# Verification Report

**Change**: `cpu-independent-tests`
**Verified at**: `2026-12-26 12:38`
**Iteration**: `2`
**Verifier**: parent session (test runs, receipt) and `superspec.verifier` (independent evidence for checks 1 to 6)

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

**Result**:

```text
Change 'cpu-independent-tests' is valid
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked, or each open box has a recorded reason

14 of 14 are ticked. Tasks 5.1 and 5.2 rest on the runs recorded in `apply.md` for `1f901d82`; they were not repeated here. The `task check` part of 5.3 failed in this run, see check 4.

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- [x] REMOVED: not applicable
- [x] RENAMED: not applicable

| Requirement | Operation | Status | Evidence (file:line) or reason |
|---|---|---|---|
| Test determinism guards: written executables | MODIFIED | Pass | `tests/repo/executable-scan.ts:217`, rule R3 `tests/repo/test-determinism.test.ts:588`, allow-list `tests/repo/executable-allow-list.ts:4` |
| Test determinism guards: `cargo` in `tests/repo/` | MODIFIED | Pass | `tests/repo/executable-scan.ts:264`, rule R14 `tests/repo/test-determinism.test.ts:668`, allow-list `tests/repo/executable-allow-list.ts:38` |
| Test determinism guards: limit of a real probe | MODIFIED | Pass | `tests/repo/determinism-scan.ts:341`, rule R6 `tests/repo/test-determinism.test.ts:612` |

The baseline has 18 scenarios for this requirement and the delta 28. None was dropped.

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test
- [x] The project test command was run fresh in this step, and **failed**

**Test command**: `task check` on `3f1919d4`, load average 121 at the start
**Result**: exit 201 after 740 s. Unit tests: 12332 pass, **1 fail**, 4 skip. Rust: 268 pass, 0 fail. Go: pass. The `build:web` step after the tests did not run; `test:unit` builds the web app itself.

Also run: `task test:os`, exit 0, 35 pass, 0 fail, 2 skip. The two guard test files alone: 144 pass, 0 fail.

**The failure**: "Merged on the forge during a push (squash)" (`tests/web/composition/shipping-real-git.e2e.test.ts`) was stopped at the 30 s limit. No assertion failed.

- The branch does not change this test or the code it runs.
- One run of the test starts about 331 git processes. Alone, at a load of about 50, it passed 3 of 3 times in 8.6 to 10.4 s.
- The whole suite was slow: 700 s, against 175 to 447 s in the runs of `apply.md`. The test took 11.0 to 16.4 s in six of those runs.
- Other tests came close to the limit in this run: the rebase case of the same test (28.8 s), "Work of a merged head" (28.5 s), the web type check (24.5 s).

This points to starvation, the class of #272, and not to a hang. That is not proven, because the run does not show where the time went.

Scenarios of the delta, all in `tests/repo/`. "TD" is `test-determinism.test.ts`, "ES" is `executable-scan.test.ts`.

| Scenario | Test |
|---|---|
| Write then exec is refused | ES "a script the test spawns"; R3 |
| Written git hook is refused | ES "a git hook" |
| Written program made executable by a command is refused | ES "a chmod command", "a chmod command with an octal mode" |
| Program written with an executable mode is refused | ES "a written file with an executable mode" |
| Program that must not run is allowed with a reason | R3 with its allow-list; TD "names a stale entry" |
| Restored folder access is accepted | ES "a folder whose access is restored" |
| Cargo in a repository test is refused | ES "cargo as the program"; R14 |
| Cargo through a repository script is refused | ES "a script that runs cargo"; R14 |
| Listed cargo run is accepted | R14 with its allow-list; TD "names a stale entry" |
| Wall-clock limit of a real probe is refused | TD "flags a numeric limit of a real agent probe", "... of a real MCP probe"; R6 |
| Limit forwarded to a fake probe is accepted | TD "accepts a limit forwarded to a fake probe" |
| The 17 other scenarios, unchanged | as listed in `plan.md`, "Scenario → test"; each was read in this step |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

All entries of the Contracts table match in name, signature and environment variables, and the five deviations match the code. `StreamEnd` and `WatchedStream` are interfaces of the planned shape.

**Drift warnings** (non-blocking): none.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

**Commit range**: `a8cfdcc0..3f1919d4`. No file under `apps`, `packages/*/src` or `crates` changed, nor `Taskfile.yml`, `package.json`, `bun.lock` or `tests/repo/timeout-baseline.json`.

---

## Issues

**CRITICAL**

1. The fresh `task check` failed (check 4). It is not caused by this branch, but a failed run is never a pass. Recommendation: the user chooses between running verify again when the machine is less busy, and making the real-git tests cheaper in this change.

**WARNING**: none.

**SUGGESTION**

1. R14 reads only `.sh` files in `scripts/`, and the header of `executable-scan.ts` does not say so. No other script calls `cargo`. Add it to the header, or widen the rule when such a script appears.
2. Two older scenarios have weak tests: "Fixture modes run at the default timeout" does not see an override with a `// timeout:` reason, and nothing checks that R1 covers `tests/server/`. Fit for #290.
3. The deferred fixed sleeps and probe limits are tracked in #438.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [ ] PASS_WITH_WARNINGS
- [x] FAIL: the fresh `task check` failed

**Next step**: the user decides on CRITICAL 1. No code was changed in this step.
