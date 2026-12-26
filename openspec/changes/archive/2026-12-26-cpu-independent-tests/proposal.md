## Why

The pre-push hook runs `task test:unit`, so a test that runs out of time on a busy machine blocks an unrelated push (#272). The largest avoidable wait that was measured is not CPU time: a script a test has just written takes 0.26 s (median) to start for the first time, and 1.6 s when 20 start together, against about 0.01 s for a script that ran before. The repository guard refuses this pattern only when the test starts the script itself, so scripts started by git or through `PATH` pass it.

## What Changes

- The release preflight, project hook and journey task tests use helper scripts committed to the repository instead of writing one per case. So does the hook test of `packages/repo-git/tests/git-cli/exec.test.ts`, which the wider guard would refuse.
- The release preflight tests use a fake `cargo` and one git repository for all cases.
- The idle stream tests report how a stream closed, and the state of the server, when they fail.
- "Restart delivers unread Inputs once" waits until both Inputs are sent and read and the session is idle, instead of 100 ms.
- The `model-pools` end to end test and the MCP check test run their real probe on a manual clock.

**Write then exec guard**
- From: refuses a script that a test writes, makes executable and starts itself.
- To: refuses a script that a test writes and makes executable, whatever starts it. A script that never runs is a listed exception with a reason.
- Reason: git hooks and programs found through `PATH` cost the same first start.
- Impact: unit tests and their support code. The macOS tests in `tests/os/` are not scanned: they run on their own, not in `task test:unit`.

**Cargo guard**
- From: a test in `tests/repo` may run `cargo`.
- To: such a test is refused, also when it runs a repository script that calls `cargo`, unless it is a listed exception with a reason.
- Reason: a real `cargo` run in a unit test competes with the other test workers.
- Impact: tests only.

**Deadline guard**
- From: does not see a deadline passed as `probeTimeoutMs` or `checkTimeoutMs`.
- To: refuses a number there when the test case uses a real probe without a manual clock.
- Reason: a busy machine can use up such a limit before the probed process has started.
- Impact: tests only.

No timeout is raised and no retry is added.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `test-determinism`: the requirement *Test determinism guards* gets the wider write then exec rule, the new `cargo` rule and the wider deadline rule.

## Impact

- Tests: `tests/repo/`, `tests/web/live/`, `tests/web/support/`, `tests/web/session-pool-acceptance.test.ts`, `packages/repo-git/tests/`, `packages/model-pools/tests/`, `packages/mcp-library/tests/`.
- No production code, API, dependency or `Taskfile.yml` change.
- #359 (web type check test) needs no code change; the acceptance runs check it.
