## Design Summary

Issue: #272 (includes #359).

**Goal.** The pre-push hook no longer blocks an unrelated push because the machine is busy.

**What was measured** (2026-12-26, 10 cores, macOS; other work was running on the machine throughout):

- `task test:unit` passed 2 of 2 runs with 20 `yes` processes beside it, at a load average of 57 to 95 (12200 pass, 0 fail). `optimize-ci-cd` had already raised the default limit from 5 s to 30 s. The issue asks for three runs in a row, so its acceptance is not yet shown.
- The first run of a newly written executable is the large avoidable cost. The wait is not CPU time of the script.

| Measurement | New file | File that ran before |
| --- | --- | --- |
| 20 scripts, one after another (median) | 258 ms | 7 ms |
| 20 scripts at once (median) | 1623 ms | 12 ms |
| `git commit` and `git checkout` that run 3 hooks | 829 to 931 ms | 59 to 94 ms (links to one shared script) |

- In a copy of the release preflight fixture, `cargo metadata` took 0.03 to 0.10 s. Each preflight case also writes and runs a new fake `gh`.
- The web type check test took 2.6 to 11.3 s, of which about 2.2 s is CPU time. A project of 115 files instead of 357 used almost the same CPU time.

**What changes:**

1. Tests that run a helper script use a script committed to the repository, and pass their data to it. This covers the release preflight tests, the project hook tests and the journey task tests.
2. The release preflight tests no longer run the real `cargo`, and build their git repository once.
3. The determinism guard refuses a test in `tests/repo` that runs `cargo`, and a test that writes a script and makes it executable, however the script is started. Exceptions are listed with a reason.
4. The idle stream tests report why a stream closed. Today they drop the error, so a failure cannot be traced to the server or the test.
5. Added on 2026-12-26, after the acceptance runs, with the user's approval: two tests that failed in those runs wait for what they check instead of for a time. "Restart delivers unread Inputs once" (#327) waits until both Inputs are sent and read and the session is idle; the `model-pools` end to end test gets a manual clock. The guard for deadlines refuses the second pattern. It also found the MCP check test named in a comment of #272, which gets the same fix.

**Specified behaviour affected.** This change alters the requirement *Test determinism guards* of `test-determinism`: it adds the `cargo` rule and widens the "write then exec" rule, which today sees only a script the test starts itself, and extends the deadline rule to the real agent and MCP probes. *Test worker cap* and *Fakes, seeds and fixtures carry no meaning in timers* stay as they are.

**Acceptance:**

- `task test:unit` passes three times in a row while a CPU-heavy job runs.
- `tests/repo/web-typecheck.test.ts` passes 20 times in a row while a CPU-heavy job runs.
- No timeout is raised and no retry is added.

## Alternatives Considered

### Alternative A: Remove the first run of new executables
- **Approach**: changes 1 to 4 above. Change 5 was added later.
- **Pros**: removes the largest cost that was measured; the guard keeps it from coming back.
- **Cons**: touches more test files; some existing tests need a listed exception.

### Alternative B: Only the direction written in the issue
- **Approach**: a fake `cargo`, one git fixture, and a guard against `cargo` in `tests/repo`.
- **Pros**: smaller diff.
- **Cons**: the project hook tests stay slow; a fake `cargo` written per case would add the cost it is meant to remove.
- **Why not chosen**: the guard would not stop the cause that was measured.

### Alternative C: Close the issue with the evidence
- **Approach**: no code change, because the suite passed under load and `optimize-ci-cd` decided on 2026-12-22 that passing under heavy outside load is not a requirement.
- **Pros**: no cost.
- **Cons**: nothing stops a new test from adding the same cost.
- **Why not chosen**: the margin stays thin for tests that run many hooks.

## Agreed Approach

Alternative A, chosen by the user on 2026-12-26.

## Key Decisions

- The web type check test stays as it is. A smaller project, as #359 proposes, does not reduce its CPU time, and the slowest run seen (11.3 s) is within the 30 s limit. The 20 runs in the acceptance check this.
- The Clippy tests in `tests/repo/rust-rules.test.ts` keep running the real `cargo`, as a listed exception: Clippy's behaviour is what they test.
- A test that writes a script to prove it does **not** run keeps doing so, as a listed exception. It does not pay for a first run when it passes.
- The decision of 2026-12-22 stands: heavy outside load is not a general requirement. The acceptance above is the check for this change only.
- `journeys.test.ts` was added to the scope after the approach was agreed, because the wider guard would refuse it.

**Out of scope:** the Rust tests of `pi-acp` (#314) and the browser checks (#307).

## Open Questions

Three failures named in the issue were not reproduced, and their causes stay unknown. This change does not claim to fix them:

- `tests/web/live/idle-stream.test.ts`: passed 5 of 5 runs, at a load average of up to 147. Change 4 makes the next failure readable.
- `packages/repo-git/tests/project-hooks.test.ts`, the 30 s stop: slowest case seen was 4.7 s. Change 1 removes a large part of its waiting, but a hanging `git` or hook process is not ruled out.
- `tests/web/composition/sessions.test.ts`, "Pool and adapter use the same sandbox": passed every run here, and the output of the original failure was not kept.
