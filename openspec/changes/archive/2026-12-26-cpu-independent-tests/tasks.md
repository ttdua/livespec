## 1. Repository tests use committed scripts

Blocked by: none

- [x] 1.1 Release preflight tests use a committed fake `gh` and `cargo` and one shared git repository
- [x] 1.2 Journey task tests use committed stubs for `e2e`, `bunx` and `bun`

## 2. Git hook tests use committed hooks

Blocked by: none

- [x] 2.1 Add the hook scripts and the helper that links them into a hooks folder
- [x] 2.2 Project hook tests and the hook tests of `GitExec` use the helper

## 3. Idle stream tests say why a stream stopped

Blocked by: none

- [x] 3.1 Add the stream reader and the server state line, with their own tests
- [x] 3.2 The three idle stream tests use them

## 4. Guards

Blocked by: 1, 2

- [x] 4.1 Add the write then exec scan and the `cargo` scan, with their own tests
- [x] 4.2 Run both as repository rules with reasoned allow-lists

## 5. Acceptance under load

Blocked by: 1, 2, 3, 4, 6

- [x] 5.1 `task test:unit` passes three times in a row beside a CPU-heavy job
- [x] 5.2 `tests/repo/web-typecheck.test.ts` passes 20 times in a row beside a CPU-heavy job
- [x] 5.3 `task check` passes, and the diff raises no timeout and adds no retry

## 6. Tests that failed in the acceptance runs

Blocked by: 4

- [x] 6.1 "Restart delivers unread Inputs once" waits until both Inputs are sent and read and the session is idle
- [x] 6.2 The `model-pools` end to end test and the MCP check test run their real probe on `ManualTimers`
- [x] 6.3 The deadline guard refuses a numeric limit for a real probe
