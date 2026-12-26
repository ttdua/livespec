## Context

See `brainstorm.md` for the measurements and the agreed approach. `task test:unit` runs with `--timeout=30000` and half the cores as workers.

The guards live in `tests/repo/test-determinism.test.ts`. They are lexical scans (`tests/repo/determinism-scan.ts`) over the tokens of `tests/repo/source-tokens.ts`, with allow-lists checked by `reconcile`, which also fails on stale entries. Before this change, the write then exec scan (R3) paired a `chmod` with a later spawn of the same identifier in the same file, so it missed git hooks, `PATH` lookups and a `chmod` run as a command.

## Goals / Non-Goals

**Goals:**
- No unit test pays for the first run of a script it wrote.
- The guard finds the forms used in the repository today.
- A failure of the idle stream tests says whether the server ended the stream, the connection failed or the server exited.

**Non-Goals:**
- Hooks that `lefthook install` writes. The two Lefthook tests check that real program.
- A guard against fixed sleeps in unit tests. About 60 lines have one, and each needs its own look; the review convention in *Tests wait on observable signals* covers them until then.
- Tests of the probes themselves that pass a generous `timeoutMs` (8 or 10 s) and expect success, in `acp-probe.test.ts` and `sdk-probe.test.ts`. None was seen to fail; take them up when one does.
- The rest of #327: retries of a Shaping and cut turns after a restart.
- A type-aware scan. A path or command built in another file stays unseen, and the header of the scan says so.

## Decisions

**1. Committed scripts take their data from outside.** A script is shared by all cases, so it holds no paths.
- Fakes found through `PATH` (`gh`, `cargo`) read environment variables that start with `FAKE_`.
- Git hooks cannot rely on the environment, because the git adapter chooses what it passes on. The hook folder holds links to one script, `mark.sh`, and a file `.mark` that names the file to write. The script finds `.mark` beside the path it was started by and writes its own link name. Checked with a relative hooks folder committed to git, a new worktree, and an absolute folder with a space and `é` in its name.
- Alternative: warm up each new script before the test. Rejected, because each case would still pay for the first run.

**2. A missing `.mark` makes the hook fail.** A wrong setup then stops the commit instead of looking like a hook that did not run.

**3. The fake `cargo` accepts only `metadata --no-deps --format-version 1`** and exits 64 otherwise, so a changed call in `scripts/release-preflight.sh` fails the tests. It lists a second package, so the script's selection by name stays tested.

**4. One repository for the preflight cases.** `beforeAll` creates it with one commit on `origin/main` and one commit beside it. The script only reads the repository. Each case keeps its own output, log and check-run files.

**5. The two rules live in a new file, `tests/repo/executable-scan.ts`.** `determinism-scan.ts` already holds eleven scans. `writeThenExec` moves there, so R3 has one implementation. Allow-lists go to `tests/repo/executable-allow-list.ts`.

**6. What R3 reports:** a `chmod` to an executable mode of a path written before it in the same or an enclosing block, or run later, a write with an executable `mode`, and a `chmod` command that adds an execute bit (`+x`, `755`), written as an argument list, as the program of a spawn or exec call, or as a shell template. Later runs count only when the path is the started program, not an argument. A file copied with its mode is not seen; the header says so. A call of `chmod` alone is not reported: tests also use it to restore the access to a folder. A `chmod` command on a folder is reported, because the scan cannot tell it from a file; no test has one. A prototype on the current tree reported nine places and no folder. Four are replaced (`release-preflight.test.ts`, `journeys.test.ts`, `project-hooks.test.ts`, and the `pre-commit` of `git-cli/exec.test.ts`); five write a program that must not run or is only looked up, and are listed.

**7. What the `cargo` rule (R14) reports in `tests/repo`:** `cargo` as the program of an argument list or of a spawn or exec call, a `cargo` shell template, a `cargo` command picked by its prefix (as `rust-rules.test.ts` picks from `Taskfile.yml`), and the path of a script in `scripts/` that calls `cargo`, when it is run or its path is built. The last form is how the preflight tests ran it. Two places are listed: the Clippy tests, and the preflight script, which gets the fake.

**8. The stream reader becomes a support helper with its own tests** (`tests/web/support/stream-watch.ts`). It keeps how the stream ended: `ended` when the server closed it, `failed` with the error when the connection broke, each with the time since the start. The failure message adds the exit code or signal of the server process and its error output, built by `serverState`, a pure function with its own test.

**9. "Restart delivers unread Inputs once" waits until both Inputs are read, both texts are recorded by the agent and the session is idle.** Under load the first prompt after the resume carries only the phase entry, and the held Inputs come in the next one; the test read too early. In 480 runs under load 10 were late and no Input was lost, so the product is right. The stored state can still be idle while an Input is handed over, so the recorded texts are part of the condition. An Input sent twice still fails the test when the second copy is recorded before the wait ends; before this change the same held for 100 ms. That the pool hands an Input over once is tested in `packages/session-pool/tests/server`. Alternative: wait for the text of both Inputs. Rejected, because a second copy could still be on its way.

**10. The two tests that pass a real probe a limit through the service and must succeed get `ManualTimers`.** Their deadline then never fires; the limit of the test case stops a hang. The deadline scan (R6) also reports a numeric `probeTimeoutMs` or `checkTimeoutMs` in a test case that calls `createAcpProbe` or `sdkMcpProbe` without `ManualTimers`. It asks for a real probe because the same options are only stored or forwarded in tests with a fake one.

## Risks / Trade-offs

- [The fake `cargo` can differ from the real one] → the JSON fields it prints are those the script reads. The release workflow runs the script with the real `cargo` before any build, so a difference stops a release rather than publishing a wrong one.
- [A test that writes to a hook link changes the committed script] → the helper only creates links and fails when the name exists.
- [The scans miss forms they do not know] → the known limits are written in the file header, as for the other scans.
- [The acceptance runs depend on the load of the machine] → the load average is recorded with each run.
