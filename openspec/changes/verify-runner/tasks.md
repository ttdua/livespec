## 1. Contracts: Verify events and output progress

Blocked by: none

- [x] 1.1 Add `verify.started { runId, changeId, unitId? }` and `verify.output { runId, changeId, tail }` to `EventPayloads` and `EVENT_TYPE_KEYS` in `packages/contracts/src/events/catalog.ts`; update `catalog.test.ts` to the 25 types (spec: domain-contracts › Domain event catalog)
- [x] 1.2 Add optional `onOutput?: (tail: string) => void` to `VerifyRequest` in `packages/contracts/src/ports/verify/port.ts`; `ScriptedVerify` calls it once with the redacted scripted tail and ignores a throwing callback (spec: domain-contracts › Verify output tail)
- [x] 1.3 Extend `describeVerifyContract` in `packages/contracts/src/testing/verify.ts` with "progress tail is redacted" and "throwing progress callback is ignored"; run it against `ScriptedVerify` in `fake.test.ts`

## 2. Bun Verify adapter

Blocked by: 1

- [x] 2.1 Extract and export `inheritedEnv()` (only `PATH`, `HOME`, `TMPDIR`, `LANG`) from `packages/repo-git/src/git-cli/runner.ts`, with `childEnv` built on it unchanged for git, so the adapter reuses the allow-list without git's extra variables (no new `process.env` reader; `tests/repo/config-env.test.ts` stays green)
- [x] 2.2 Implement and export `BunVerify` in `packages/repo-git/src/verify/bun-verify.ts`: `/bin/sh -c` in its own process group, combined output into a rolling buffer, `onOutput` with `redactAndTail`, outcome mapping, timeout and abort with group `SIGTERM` then `SIGKILL` and pipe abandonment (design D2)
- [x] 2.3 Add `packages/repo-git/test/bun-verify.contract.test.ts` running `describeVerifyContract` against `BunVerify` in a temp directory, plus tests for the parent environment staying out and for descendants stopped on timeout (spec: Bun Verify adapter, Verify child environment, Verify process termination)

## 3. Temporary verify worktree in RepoWorkspace

Blocked by: none

- [x] 3.1 Add `resolveCommit`, `openVerifyBase` and `removeVerifyBase` to `RepoWorkspace` (new helpers in `workspace/names.ts` for `.worktrees/.verify-<id>` and `livespec-verify/<id>`; the operations in `worktree-lifecycle.ts` through `Operation` with spans `repo.resolve-commit`, `repo.open-verify-base`, `repo.remove-verify-base`) (spec: repo-workspace › Temporary verify worktree)
- [x] 3.2 Unit tests in `workspace/repo-workspace.test.ts` with `InMemoryGit`: resolve to sha, unknown revision `not-found`, existing path or branch `exists`, open at base leaves the change worktree unchanged, forced and repeatable removal, push of `livespec-verify/r1` refused with `push-refused` (spec: Temporary verify worktree operations)
- [x] 3.3 Git CLI test in `packages/repo-git/test/git-cli.test.ts` (or the acceptance e2e) that opens and removes a verify worktree on a real clone with the change worktree's status unchanged

## 4. Verify runner core

Blocked by: 1, 3

- [x] 4.1 Storage: `packages/repo-git/src/verify/migrations.ts` (`verify` module, `202612110100_verify_create_runs`, table `verify_runs` with its two indexes), `VerifyTables`, and `run-repository.ts` (insert, finish, get, list by change in one query, find memo, list running); add `@livespec/store` and `kysely` 0.29.9 as exact workspace dependencies of `@livespec/repo-git` (design D12)
- [x] 4.2 Request validation and targets in `verify/targets.ts` (`invalid-request` cases incl. base revision rules; directory per target; `unitId` from target) (spec: Verify run targets, Verify request validation)
- [x] 4.3 `DependencyLinker` port with node `fs` adapter and in-memory fake in `verify/dependency-links.ts`, linking `node_modules`, `.venv`, `vendor` from the change worktree root (spec: Dependency links in the base worktree)
- [x] 4.4 Output throttle in `verify/throttle.ts`: leading publish, pending tail, ordered chain, `flush()` awaited before finish, nothing after close; tests with a manual timer (spec: Throttled Verify output events)
- [x] 4.5 `VerifyRunner` in `verify/runner.ts`: serialised `start` (validate, base sha + memo, busy check, insert + `verify.started` in one `transact`), background job (base setup, port run, throttle, finish + `verify.finished` in one `transact`, cleanup in `finally`), `wait`, `cancel`, `get`, `list`; redacted command; known secrets merged with request secrets (design D7–D11)
- [x] 4.6 `SignalSink` type and the `signal` Input on finish with `idempotencyKey` `verify:<runId>`; enqueue failure (an error result or a throw) logged at `error` (spec: Verify result as a signal Input)
- [x] 4.7 `recover()`: close `running` rows as `cannot-run`/`cancelled`, record `verify.finished`, remove base worktrees, no Input (spec: Recovery of interrupted runs)
- [x] 4.8 Spans `verify.start` / `verify.run` and logs per design D15 (spec: Verify runner observability)
- [x] 4.9 Runner tests in `verify/runner.test.ts` with `ScriptedVerify`, `InMemoryGit`, `InMemoryEventBus`, `ManualClock`, a test store, a recording logger and tracer, and a fake `SignalSink`, covering every scenario of the `verify-runner` spec except the adapter and composition ones
- [x] 4.10 Export `BunVerify`, `VerifyRunner`, its types, `verifyMigrations`, `VerifyTables` and the `DependencyLinker` adapter from `packages/repo-git/src/index.ts`; fakes from `testing.ts`

## 5. End-to-end Verify acceptance on real git

Blocked by: 2, 4

- [x] 5.1 `packages/repo-git/test/verify-runner.e2e.test.ts` with `GitCli`, `BunVerify`, the node `fs` linker and a temp store: red/green/cannot-run distinguished; known token absent from stored command, tail, events and Input; red-on-base leaves the change worktree's head, branch, files and status unchanged and leaves no verify worktree or branch; linked `node_modules` survives removal (issue acceptance criteria)

## 6. Composition binding

Blocked by: 2, 4

- [x] 6.1 `compose.ts`: add `verifyMigrations`; pass `BunVerify` and the node `fs` linker; build `knownSecrets` from `forge.knownTokens.list()` and `config.telemetry.dsn`
- [x] 6.2 `tokens.ts` / `wire.ts`: `VerifyToken`, `VerifyRunnerToken` singleton wired from the store, `RepoWorkspace`, port, linker, bus, clock, ids, `InputQueue` as `SignalSink`, logger and tracer
- [x] 6.3 Call `recover()` once in `composeApp` after wiring; a test with the real `InputQueue` checks the `signal` Input; tests for "Runner resolves from the app container" and "Interrupted runs are recovered at start" next to the existing composition tests
- [x] 6.4 Run `bun run check` and fix failures
