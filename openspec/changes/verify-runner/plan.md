# Verify Runner Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`verify-runner`, `domain-contracts`, `repo-workspace`) and `design.md`.

**Goal:** Run a unit's `Verify` command in a worktree or on `Base` as a background job, store red/green/cannot-run evidence with a redacted tail, publish live events, and deliver the result as a `signal` Input.

**Architecture:** In `@livespec/contracts`, the event catalog gains two events and `VerifyRequest` gains `onOutput`. In `@livespec/repo-git`, `BunVerify` implements `VerifyPort`; `RepoWorkspace` gains a temporary verify worktree; and a new `verify/` folder holds `VerifyRunner`, its SQLite run repository, its throttle, its target rules and a `DependencyLinker` port. The web composition root wires it all together and calls `recover()` at start.

**Tech Stack:** Bun 1.4 (`Bun.spawn`, `bun:test`), TypeScript strict, Kysely 0.29.9 on `bun:sqlite` via `@livespec/store`.

## Global Constraints

- Bun only (`bun`, `bunx`). Pin exact versions: `kysely` is `0.29.9`, as in the other packages.
- Code, comments, docs and commits are in English.
- TDD: write the failing test first.
- Apply the `coding-standards` and `ddd-standards` skills.
- No `process.env` read outside `packages/config/src`, `packages/adapter-bun` and the already exempted `packages/repo-git/src/git-cli/runner.ts`.
- `OUTPUT_TAIL_BYTES` = 8192. The redaction marker is `[redacted]`.
- The output throttle interval defaults to 1000 ms.
- The timeout range is an integer from 1 to 86 400 000 ms.
- The Input key is `verify:<runId>`, the class is `signal`, and keys are at most 200 characters.
- The temporary worktree path is `<clone>/.worktrees/.verify-<id>` and its branch is `livespec-verify/<id>`.
- Dependency folders linked: `node_modules`, `.venv`, `vendor`.
- Migration module `verify`, name `202612110100_verify_create_runs`, table `verify_runs`.
- `bun run check` passes at the end.

## Review Focus

1. **A command printing a token split across two output chunks.** The tail must still be redacted. Pinned in Task 2: the "secret split across chunks" test.
2. **A `start` racing `recover()` or another `start` on the same base key.** It must not create two runs. Pinned in Task 4: the "Concurrent starts" test and the "concurrent base start" test.
3. **A command that exits immediately with a huge output burst.** The progress callbacks must not grow without bound, and the stored tail is at most 8192 bytes. Pinned in Task 2: the "burst output keeps a bounded tail" test.
4. **A base worktree whose removal fails, for example because a file is locked.** The run is still stored as finished and an `error` log is written. Pinned in Task 4: the "cleanup failure keeps the run" test.
5. **A run started for an unknown change worktree.** It finishes as `cannot-run`/`no-directory` and is never `red`. Pinned in Task 4: the "missing worktree cannot run" test.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `EventPayloads["verify.started"]` | new | `{ readonly runId: VerifyRunId; readonly changeId: ChangeId; readonly unitId?: UnitId }` | yes |
| `EventPayloads["verify.output"]` | new | `{ readonly runId: VerifyRunId; readonly changeId: ChangeId; readonly tail: string }` | yes |
| `VerifyRequest` | modified | adds `readonly onOutput?: (tail: string) => void`; the tail is already redacted and at most `OUTPUT_TAIL_BYTES` | yes |
| `inheritedEnv` | new | `inheritedEnv(): Record<string,string>`, which returns only the set values of `PATH`, `HOME`, `TMPDIR` and `LANG`; exported from `git-cli/runner.ts`, where `childEnv` now builds on it (no behaviour change for git) | no |
| `BunVerify` | new | `class BunVerify implements VerifyPort { constructor(opts?: { killGraceMs?: number }) }` | yes |
| `RepoWorkspace.resolveCommit` | new | `(ref: RepoRef, rev: string) => Async<string, RepoWorkspaceErrorCode>` | yes |
| `RepoWorkspace.openVerifyBase` | new | `(ref: RepoRef, opts: { id: string; sha: string }) => Async<WorktreeInfo, RepoWorkspaceErrorCode>`; an `id` not matching `^[a-z0-9][a-z0-9-]*$` is refused with `invalid-name` | yes |
| `RepoWorkspace.removeVerifyBase` | new | `(ref: RepoRef, opts: { id: string }) => Async<void, RepoWorkspaceErrorCode>`; same `id` rule | yes |
| `verifyBasePath` / `verifyBaseBranch` / `isVerifyId` | new | `(ref: RepoRef, id: string) => string` (built on the existing `clonePath`) / `(id: string) => string` / `(id: string) => boolean` in `workspace/names.ts` | no |
| `VerifyTarget` | new | `{ kind: "change"; ref: ChangeRef } \| { kind: "unit"; ref: UnitRef } \| { kind: "base"; ref: ChangeRef; unit?: string; base: string }` | yes |
| `VerifyRunRequest` | new | `{ projectId: ProjectId; changeId: ChangeId; sessionId?: SessionId; target: VerifyTarget; command: string; timeoutMs: number; secrets?: readonly string[] }` | yes |
| `VerifyRun` | new | `{ id: VerifyRunId; projectId; changeId; unitId?: UnitId; sessionId?; targetKind: "change"\|"unit"\|"base"; target: VerifyTarget (no credentials); baseSha?: string; command: string (redacted); timeoutMs: number; state: "running"\|"finished"; outcome?: VerifyOutcome["kind"]; exitCode?: number\|null; signal?: string\|null; reason?: CannotRunReason; durationMs?: number; outputTail: string; startedAt: Date; finishedAt?: Date }` | yes |
| `VerifyRunnerErrorCode` | new | `"invalid-request" \| "busy" \| "not-found" \| "not-running" \| "stopped"`; `busy` details `{ runId: VerifyRunId }` | yes |
| `VerifyRunner` | new | `start(req: VerifyRunRequest): Async<VerifyRun, "invalid-request"\|"busy">`; `wait(id): Async<VerifyRun, "not-found">`; `cancel(id): Async<void, "not-found"\|"not-running">`; `get(id): Async<VerifyRun, "not-found">`; `list(q: { changeId: ChangeId }): Promise<readonly VerifyRun[]>`; `recover(): Promise<number>` (count closed); `stop(): Promise<void>` aborts every in-flight run and awaits them (bounded, default 10 000 ms); after `stop`, `start` returns error `stopped`, so `start` is `Async<VerifyRun, "invalid-request"\|"busy"\|"stopped">` (added after the final review by user decision on 2026-12-08: in-flight detached process groups and `running` rows must not outlive scope disposal) | yes |
| `VerifyDb` | new | `OutboxTables & VerifyTables`; named alias so repository and transaction types line up | no |
| `VerifyRunnerDeps` | new | `{ db: Kysely<VerifyDb>; workspace: Pick<RepoWorkspace,"resolveCommit"\|"openVerifyBase"\|"removeVerifyBase">; verify: VerifyPort; linker: DependencyLinker; bus: EventBus; clock: Clock; ids: IdGenerator; signals?: SignalSink; knownSecrets: () => readonly string[]; logger: Logger; tracer: Tracer; outputIntervalMs?: number; schedule?: (fn: () => void, ms: number) => () => void }` | yes |
| `SignalSink` | new | `Pick<InputQueue, "enqueue">` expressed locally as `{ enqueue(raw: SignalInput): Async<unknown, string> }` with `SignalInput = { projectId: ProjectId; sessionId: SessionId; class: "signal"; text: string; idempotencyKey: string }`, so it matches `validateNewInput` in `packages/inputs/src/domain/validate-input.ts`. A result that is not `ok`, or a thrown error, counts as an enqueue failure | yes |
| `DependencyLinker` | new | `{ link(from: string, to: string, names: readonly string[]): Promise<readonly string[]> }`, which returns the linked names; adapters `fsDependencyLinker`, fake `RecordingDependencyLinker` | yes |
| `verifyMigrations` / `VerifyTables` | new | `ModuleMigrations` for module `verify`; `VerifyTables = { verify_runs: VerifyRunRow }` (columns in design D12) | yes |
| `VerifyToken` / `VerifyRunnerToken` | new | `token<VerifyPort>("Verify")`, `token<VerifyRunner>("VerifyRunner")` in `apps/web/src/lib/server/composition/tokens.ts` | no |

---

## Task 1: Contracts: Verify events and output progress — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/events/catalog.ts`, `packages/contracts/src/events/catalog.test.ts`
- Modify: `packages/contracts/src/ports/verify/port.ts`, `packages/contracts/src/ports/verify/fake.ts`, `packages/contracts/src/ports/verify/fake.test.ts`
- Modify: `packages/contracts/src/testing/verify.ts`

**Interfaces:** produces `EventPayloads["verify.started"]`, `EventPayloads["verify.output"]`, `VerifyRequest.onOutput`.

- [ ] **Step 1:** In `catalog.test.ts`, change the expected `EVENT_TYPES` to the 25 types in the spec's order, with `verify.started` and `verify.output` before `verify.finished`. Add a type-level sample of both events as `DomainEvent`, and add `case "verify.started"` and `case "verify.output"` to the exhaustive switch near `catalog.test.ts:92`. Run `bun test packages/contracts/src/events` and expect a FAIL.
- [ ] **Step 2:** Add both payloads and both keys to `catalog.ts`. Run the tests again and expect a PASS.
- [ ] **Step 3:** In `testing/verify.ts`, add two contract tests:
  - "progress tail is redacted": `print("tok-123")` with secrets `["tok-123"]` and an `onOutput` that collects tails. Expect at least one call, and no collected tail containing `tok-123`.
  - "throwing progress callback is ignored": `pass` with `onOutput: () => { throw new Error("x") }`. Expect `green`.
- [ ] **Step 4:** Run `bun test packages/contracts` and expect a FAIL in the fake suite.
- [ ] **Step 5:** Add `onOutput` to `VerifyRequest`. In `ScriptedVerify.run`, call `req.onOutput?.(outputTail)` inside `try {} catch {}` before it resolves, for green and red outcomes. Run the tests and expect a PASS.
- [ ] **Step 6:** Commit `feat(contracts): verify.started and verify.output events and Verify output progress`.

---

## Task 2: Bun Verify adapter — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Modify: `packages/repo-git/src/git-cli/runner.ts` (export `inheritedEnv`), `packages/repo-git/src/index.ts` (export `BunVerify`)
- Create: `packages/repo-git/src/verify/bun-verify.ts`, `packages/repo-git/src/verify/output-buffer.ts`, `packages/repo-git/src/verify/output-buffer.test.ts`
- Create: `packages/repo-git/test/bun-verify.contract.test.ts`

**Interfaces:**
- Consumes: `VerifyPort`, `redactAndTail`, `OUTPUT_TAIL_BYTES` and `describeVerifyContract` from Task 1.
- Produces: `BunVerify`.

- [ ] **Step 1:** Write `output-buffer.test.ts` for `class OutputBuffer { constructor(secrets: readonly string[], maxBytes?: number); append(chunk: Uint8Array): void; tail(): string }`:
  - **"secret split across chunks"**: append `"tok-"` then `"123\n"` with secrets `["tok-123"]`. Expect `tail()` to be `"[redacted]\n"`.
  - **"burst output keeps a bounded tail"**: append 1 MB in 64 KB chunks. Expect the retained raw size to be at most `8192 + longest secret` plus one chunk boundary, and the `tail()` byte length to be at most 8192.
  - Run the tests and expect a FAIL.
- [ ] **Step 2:** Implement `OutputBuffer`. It keeps the raw bytes, trimmed after each append to `maxBytes + max(secret byte length)`, and `tail()` returns `redactAndTail(decode(raw), secrets, maxBytes)`. Run the tests and expect a PASS.
- [ ] **Step 3:** Write `test/bun-verify.contract.test.ts`. It calls `describeVerifyContract("BunVerify", setup)` with a `makeTemp()` directory and these commands:
  - `pass`: `true`;
  - `exit3`: `exit 3`;
  - `slow`: `sleep 2`, with `slowMs` 2000;
  - `print(t)`: `printf '%s\n' '<t>'`;
  - `printLong(n, last)`: `head -c <n> /dev/zero | tr '\0' x; printf '\n%s\n' '<last>'`;
  - `printChunks`: `printf` plus `sleep 0.05` per chunk.

  Add the extra tests:
  - **"Parent environment stays out"**: set `process.env.LIVESPEC_TEST_SECRET = "s3cret"` in the test and run `env`. Expect the tail not to contain `s3cret`, `LC_ALL` or `GIT_TERMINAL_PROMPT`.
  - **"Descendants are stopped on timeout"**: run `(sleep 30 &) ; sleep 30` with a 300 ms timeout. Expect `cannot-run`/`timeout` and a resolution in under 1300 ms. Then check that `pgrep -g <pgid>` finds nothing; record the pgid through the command `echo $$ > pid; …`.
  - **"spawn error"**: a `cwd` that is a file, not a directory. Expect `cannot-run` with reason `no-directory` or `spawn-error`, never `red`.
  - **"already aborted"**: a signal aborted before `run`. Expect `cannot-run`/`cancelled` and no spawn.
  - **"stderr is in the tail"**: `echo out; echo err >&2`. Expect the tail to contain both lines in that order.

  Run the tests and expect a FAIL (no module).
- [ ] **Step 4:** Extract and export `inheritedEnv()` from `runner.ts`; `childEnv` builds on it, with no behaviour change for git. Run `bun test packages/repo-git/src/git-cli tests/repo/config-env.test.ts` and expect a PASS.
- [ ] **Step 5:** Implement `BunVerify.run` in `bun-verify.ts`, following design D2:
  - When the signal is already aborted, return `cancelled` without spawning. Check the directory with `stat`; when it is missing or not a directory, return `no-directory`.
  - Spawn `Bun.spawn(["/bin/sh","-c",`exec 2>&1\n${command}`], { cwd, env: inheritedEnv(), stdin: "ignore", stdout: "pipe", stderr: "ignore", detached: true })` inside a try block; a throw returns `spawn-error`. `exec 2>&1` merges stderr into stdout in order and does not change the exit code.
  - Read stdout into the `OutputBuffer` and call `onOutput` in a guarded `try` after each chunk.
  - Export `BunVerify` from `src/index.ts`.
  - Timeout and abort call `process.kill(-pid, "SIGTERM")`, then `SIGKILL` after `killGraceMs` (default 500). They abandon the pipes after another grace period and record which one fired.
  - Map the exit: 127 is `not-found`; ours is `timeout` or `cancelled`; 0 is `green`; anything else is `red` with `exitCode` and `signalCode`.
  - Measure the duration with `performance.now()`.
- [ ] **Step 6:** Run `bun test packages/repo-git/test/bun-verify.contract.test.ts packages/repo-git/src/verify` and expect a PASS.
- [ ] **Step 7:** Commit `feat(repo-git): Bun Verify adapter`.

---

## Task 3: Temporary verify worktree in RepoWorkspace — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/repo-git/src/workspace/names.ts`, `packages/repo-git/src/workspace/names.test.ts`
- Modify: `packages/repo-git/src/workspace/worktree-lifecycle.ts`, `packages/repo-git/src/workspace/repo-workspace.ts`
- Modify: `packages/repo-git/src/workspace/repo-workspace.test.ts`, `packages/repo-git/test/git-cli.test.ts`

**Interfaces:** produces `RepoWorkspace.resolveCommit`, `openVerifyBase`, `removeVerifyBase`, `verifyBasePath` and `verifyBaseBranch`.

- [ ] **Step 1:** Add tests to `names.test.ts`:
  - `verifyBasePath(REPO, "r1")` is `/p/acme/app/.worktrees/.verify-r1`;
  - `verifyBaseBranch("r1")` is `livespec-verify/r1`;
  - `isVerifyId("r1")` is true, and `isVerifyId("../x")` and `isVerifyId("")` are false;
  - `isPushBranch("livespec-verify/r1")` is false (pins existing behaviour).

  Run them and expect a FAIL. Implement the helpers next to the existing path helpers, then run them again and expect a PASS.
- [ ] **Step 2:** Add tests to `repo-workspace.test.ts` (`InMemoryGit`):
  - "Base revision resolves to a sha": the result matches `/^[0-9a-f]{40}$/` and equals `git.resolveRef(CLONE,"main")`.
  - "Unknown revision": the code is `not-found`.
  - "Temporary worktree at the base": with a commit on the change, the worktree is listed at `.verify-r1` on `livespec-verify/r1` at the sha. The change worktree's `status` before and after is deep-equal.
  - "existing path or branch": a second `openVerifyBase` gives `exists`.
  - "Removal is forced and repeatable": write a file, remove twice, and expect both results ok. The worktree is not listed, and the branch resolve gives `not-found`.
  - "Verify branches are never pushed": `ws.push(REPO, { branch: "livespec-verify/r1" })` gives `push-refused`, and the remote has no branch `livespec-verify/r1`. This pins existing behaviour, so it passes before the implementation.
  - "invalid verify id": `openVerifyBase(REPO, { id: "../x", sha })` gives `invalid-name`.
  - The spans `repo.resolve-commit`, `repo.open-verify-base` and `repo.remove-verify-base` are recorded.

  Run the tests and expect a FAIL.
- [ ] **Step 3:** Implement the three methods in `WorktreeLifecycle`, each through `op.run(name, cloneKey, attrs, …)`:
  - `resolveCommit` uses `git.resolveRef(clone, rev)`.
  - `openVerifyBase` uses `git.addWorktree(clone, { path, branch, from: sha })`.
  - `removeVerifyBase` uses `removeWorktree(force: true)` and ignores `not-found`, then `deleteBranch` and ignores `not-found`.
  - `openVerifyBase` and `removeVerifyBase` refuse an `id` that fails `isVerifyId` with `invalid-name` before any git call.

  Delegate the three methods from `RepoWorkspace`. Run the tests and expect a PASS.
- [ ] **Step 4:** In `test/git-cli.test.ts`, add "verify worktree on a real clone":
  1. Clone the seeded bare remote.
  2. Open change `add-login`, add an uncommitted file to it, and snapshot its status.
  3. Open and remove `.verify-r1` at `main`.
  4. Expect the status to equal the snapshot, and `git worktree list` and `git branch --list 'livespec-verify/*'` to be free of the verify worktree and branch.

  Run the test and expect a PASS.
- [ ] **Step 5:** Commit `feat(repo-git): temporary verify worktree at a base commit`.

---

## Task 4: Verify runner core — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10
**Difficulty:** Very Hard
**Blocked by:** Task 1, Task 3

**Files:**
- Modify: `packages/repo-git/package.json` (add `"@livespec/store": "workspace:*"` and `"kysely": "0.29.9"`), `bun.lock`; run `bun install` right after editing `package.json`, before Step 1's tests
- Create: `packages/repo-git/src/verify/migrations.ts`, `packages/repo-git/src/verify/schema.ts`, `packages/repo-git/src/verify/run-repository.ts`, `packages/repo-git/src/verify/run-repository.test.ts`
- Create: `packages/repo-git/src/verify/targets.ts`, `packages/repo-git/src/verify/targets.test.ts`
- Create: `packages/repo-git/src/verify/dependency-links.ts`, `packages/repo-git/src/verify/dependency-links.test.ts`
- Create: `packages/repo-git/src/verify/throttle.ts`, `packages/repo-git/src/verify/throttle.test.ts`
- Create: `packages/repo-git/src/verify/signal.ts` (`SignalSink`, `signalText(run)`)
- Create: `packages/repo-git/src/verify/runner.ts`, `packages/repo-git/src/verify/runner.test.ts`, `packages/repo-git/src/verify/test-support.ts`
- Modify: `packages/repo-git/src/index.ts`, `packages/repo-git/src/testing.ts`

**Interfaces:**
- Consumes: Task 1 events and `onOutput`; `RepoWorkspace.resolveCommit`, `openVerifyBase` and `removeVerifyBase` from Task 3.
- Produces: `VerifyRunner`, `createVerifyRunner(deps: VerifyRunnerDeps): VerifyRunner`, `VerifyRun`, `VerifyRunRequest`, `VerifyTarget`, `SignalSink`, `DependencyLinker`, `fsDependencyLinker`, `RecordingDependencyLinker`, `verifyMigrations` and `VerifyTables`.

- [ ] **Step 1 (storage):** Write the tests in `run-repository.test.ts` with `createTestStore({ modules: [verifyMigrations] })`:
  - an insert then `get` round-trips every column;
  - `finish` sets the outcome fields;
  - `listByChange` orders by `started_at` then `id` and excludes other changes;
  - `findMemo(project, change, unit, sha, command)` returns the newest `green` or `red` row and ignores `cannot-run`;
  - `listRunning` returns only rows whose state is `running`.

  Run them and expect a FAIL. Implement `migrations.ts` (design D12), `schema.ts` and `run-repository.ts` in the style of `packages/usage/src/store`. Run them again and expect a PASS.
- [ ] **Step 2 (targets):** Write `targets.test.ts` for `validateRequest(raw: VerifyRunRequest): Result<ValidRequest, DomainError<"invalid-request">>` and `targetDirectory(t: VerifyTarget): string`. Cover:
  - an empty or whitespace command;
  - timeouts 0, 1.5 and 86 400 001;
  - an empty `projectId`;
  - unit name `Form`;
  - base revisions `""`, `--output=x`, `main:x`, `a..b`, `ma in` and `"m\u0001"`;
  - `unitId` taken from a unit target and from a base target with `unit`;
  - "Unit run uses the unit worktree": the path is `<clone>/.worktrees/add-login--form`.

  Run the tests and expect a FAIL; implement them; run again and expect a PASS.
- [ ] **Step 3 (links):** Write `dependency-links.test.ts` for `fsDependencyLinker` in a temp directory. `from` has `node_modules/pkg/index.js` and `.venv/`, and `to` is empty. Expect `link` to return `["node_modules",".venv"]`, `to/node_modules` to be a symlink to `from/node_modules`, and `vendor` to be skipped. Also, an existing `to/node_modules` is left alone. Run them and expect a FAIL; implement them plus `RecordingDependencyLinker` (records its calls, links nothing); run again and expect a PASS.
- [ ] **Step 4 (throttle):** Write `throttle.test.ts` for `createOutputThrottle({ intervalMs, schedule, publish }): { push(tail: string): void; flush(): Promise<void>; close(): void }`, using a manual scheduler:
  - the first push publishes at once;
  - pushes inside the window publish only the last tail when the window fires;
  - `flush()` publishes a pending tail and resolves after the publish resolves;
  - after `close()`, `push` publishes nothing;
  - publishes are chained in order.

  Run them and expect a FAIL; implement; run again and expect a PASS.
- [ ] **Step 5 (runner tests):** Write `runner.test.ts`. The harness in `test-support.ts` builds:
  - `ScriptedVerify` with `/p/acme/app/.worktrees/add-login`, `…/add-login--form` and the `.verify-*` directories added on open, through a wrapper around the workspace that calls `addDirectory`;
  - `InMemoryGit` with the change opened, plus a `RepoWorkspace`;
  - `InMemoryEventBus`, `ManualClock`, `SequentialIdGenerator`;
  - a test store;
  - `RecordingDependencyLinker`;
  - a fake `SignalSink` that records calls and can be set to return `invalid-input` or to throw;
  - `ChunkingVerify`: a test `VerifyPort` that calls `onOutput` with scripted chunks on a manual scheduler, then resolves when released;
  - the recording logger and tracer;
  - `knownSecrets: () => ["ghp_known"]`.

  One test per scenario, named as in the spec:
  - "Start returns before the command ends": use a `VerifyPort` wrapper whose run awaits a gate promise.
  - "Invalid requests are refused".
  - "Red, green and cannot-run are distinguished".
  - "Wait returns the stored run".
  - "Unit run uses the unit worktree".
  - "Second run in a busy directory is refused".
  - "Concurrent starts".
  - "Red-on-base run does not touch the change worktree": in-memory status snapshot, and no `.verify-` worktree or `livespec-verify/` branch left.
  - "Dependencies are linked, not moved": the linker is called with `(changeDir, baseDir, ["node_modules",".venv","vendor"])`.
  - "Unresolvable base cannot run".
  - "Cancel during base setup": a workspace wrapper whose `openVerifyBase` awaits a gate.
  - "Same base and command are run once".
  - "Cannot-run is retried".
  - "New base commit is run again".
  - "In-flight base run is not started twice".
  - "Cancelled run cannot run".
  - "Started then finished".
  - "A run publishes started, output and finished in order".
  - "Pending output is flushed before finish".
  - "Finished run reaches its session".
  - "Failed enqueue keeps the run".
  - "Known tokens never stored": check the stored command and tail, every `verify.output`, the Input text, and every log or span field via `JSON.stringify`.
  - "List covers every run of the change": pass `db.withPlugin(countingPlugin)` (a `KyselyPlugin` whose `transformQuery` increments a counter) to the runner, and expect one query for `list`.
  - "Running rows are closed at start".
  - "Cannot-run is logged as a warning".

  Add the Review Focus tests:
  - "concurrent base start";
  - "cleanup failure keeps the run": `removeVerifyBase` returns `failed`; the run is finished, and there is one `error` log with the run id;
  - "missing worktree cannot run": no `addDirectory`; the result is `cannot-run`/`no-directory`.

  Run them and expect a FAIL.
- [ ] **Step 6 (runner):** Implement `createVerifyRunner(deps)` in `runner.ts` per design D7–D11 and D13–D15, as red/green slices, each with its own subset of the Step 5 tests going green before the next: (a) start, validate, busy and list; (b) run, finish, events and wait/cancel; (c) base, memo and cleanup; (d) signal Input; (e) recover and observability.
  - `start` goes through an internal serial queue keyed by project id (reuse `createSerialQueue` from `workspace/serial.ts`), so one project's slow clone does not block another project's start.
  - The background job is launched only after the `verify.started` publish resolves. `throttle.flush()` and then `throttle.close()` run before the finish transaction, and a late timer is a no-op.
  - An in-memory `Map<VerifyRunId, { controller; done: Promise<VerifyRun>; busyKey }>` tracks in-flight runs.
  - The background job is a detached promise that never rejects.
  - `signalText(run)` lives in `signal.ts`. Its first line is `Verify <runId> <outcome> (exit <code> | <reason>) in <ms> ms`, followed by a fenced tail.

  Keep each function single-purpose: `startRun`, `executeRun`, `prepareBase`, `finishRun`, `notify`, `cleanupBase`. Run the tests and expect a PASS.
- [ ] **Step 7 (exports):** Export the Interfaces "Produces" names from `src/index.ts` (next to `BunVerify` from Task 2), and `RecordingDependencyLinker` from `src/testing.ts`. Run `bun run typecheck` and `bun test packages/repo-git`, and expect a PASS.
- [ ] **Step 8:** Commit `feat(repo-git): verify runner with run records, live events and signal Inputs`.

---

## Task 5: End-to-end Verify acceptance on real git — implements 5

**Covers:** 5.1
**Difficulty:** Normal
**Blocked by:** Task 2, Task 4

**Files:**
- Create: `packages/repo-git/test/verify-runner.e2e.test.ts`

**Interfaces:** consumes `BunVerify`, `createVerifyRunner`, `fsDependencyLinker`, `RepoWorkspace` with `GitCli`, and the `makeTemp`, `isolatedGitEnv` and `seedBareRemote` helpers from `test/support/temp.ts`.

- [ ] **Step 1:** Write the acceptance tests:
  - **"red, green and cannot-run on real commands"**: run `true`, `exit 3`, `livespec-no-such-cmd` and `sleep 2` (timeout 200). Expect the stored outcomes to be green/0, red/3, cannot-run/not-found and cannot-run/timeout.
  - **"known token never stored"**: knownSecrets `["ghp_known"]`; command `X=ghp_known sh -c 'echo $X'`. Check the stored row, the bus events and the sink text.
  - **"red-on-base leaves the change worktree untouched"**:
    1. The change worktree has a commit ahead of `main`, an uncommitted file and `node_modules/pkg/index.js`.
    2. Run a base run of `test -f node_modules/pkg/index.js && touch made && exit 1`.
    3. Expect red. The change worktree's `git status --porcelain`, `rev-parse HEAD`, branch and file list are equal before and after. No `.worktrees/.verify-*` path and no `livespec-verify/*` branch remain, and `node_modules/pkg/index.js` still exists in the change worktree.
- [ ] **Step 2:** Run `bun test packages/repo-git/test/verify-runner.e2e.test.ts` and expect a PASS (fix the runner only within the scope of Task 4's files).
- [ ] **Step 3:** Commit `test(repo-git): verify runner acceptance on real git`.

---

## Task 6: Composition binding — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4
**Difficulty:** Normal
**Blocked by:** Task 2, Task 4

**Files:**
- Modify: `apps/web/src/lib/server/composition/compose.ts`, `apps/web/src/lib/server/composition/wire.ts`, `apps/web/src/lib/server/composition/tokens.ts`
- Modify: `tests/web/composition/wire.test.ts`, `tests/web/composition/compose.test.ts`
- Modify: the `AppDatabase` type in `tokens.ts` (add `VerifyTables`; `StoreToken` is `Kysely<AppDatabase>`)

**Interfaces:** consumes `BunVerify`, `createVerifyRunner`, `fsDependencyLinker`, `verifyMigrations` and `VerifyTables` from Task 4, plus `InputQueueToken` and `RepoWorkspaceToken`. Produces `VerifyToken` and `VerifyRunnerToken`.

- [ ] **Step 1:** In `wire.test.ts`, add "Runner resolves from the app container": resolving `VerifyRunnerToken` twice gives the same instance (`toBe`). Also in `wire.test.ts`, add "finished run queues a real signal Input": wire with the real `createInputQueue` and a `ScriptedVerify`, start a run with a `sessionId`, `wait`, and expect one `signal` Input with `idempotencyKey` `verify:<runId>` for that session. In `compose.test.ts`, add "Interrupted runs are recovered at start": pre-migrate a data dir and insert a `running` row into `verify_runs`, then call `composeApp`. Expect the row to be `finished` with `cannot-run`/`cancelled`. Run them and expect a FAIL.
- [ ] **Step 2:** Wire it up:
  - `compose.ts` adds `verifyMigrations`, passes `verify: new BunVerify()`, `linker: fsDependencyLinker` and `knownSecrets: () => [...forge.knownTokens.list(), ...(config.telemetry.dsn ? [config.telemetry.dsn] : [])]` (the resolved `forge`, so an injected forge's tokens count) into `wireApp`, and awaits `scope.resolve(VerifyRunnerToken).recover()` inside the existing `try`, so a failure disposes the scope.
  - `wire.ts` binds `VerifyToken` (a value) and `VerifyRunnerToken` (a singleton, with `signals` set to `r.resolve(InputQueueToken)`).
  - Test adapters default to `ScriptedVerify` and `RecordingDependencyLinker` where `wireApp` args are optional.
- [ ] **Step 3:** Run `bun test tests/web/composition` and expect a PASS.
- [ ] **Step 4:** Run `bun run check` and expect every step to pass: typecheck, lint, format, test and build.
- [ ] **Step 5:** Commit `feat(web): bind the verify runner and recover interrupted runs at start`.

---

## Scenario → test

**domain-contracts**
- Catalog is closed and complete → `packages/contracts/src/events/catalog.test.ts`: the `EVENT_TYPES` test (Task 1).
- Payloads carry their subjects → `catalog.test.ts`: the type samples, including `verify.started` and `verify.output` (Task 1).
- Handlers switch exhaustively → the existing typecheck test in `catalog.test.ts` (Task 1).
- Workflow outcome events → the existing `catalog.test.ts` (unchanged).
- Exit zero is green, Non-zero exit is red, Missing command cannot run, Timeout cannot run, Cancellation cannot run, Missing directory cannot run, Secrets are redacted, Output is truncated to its tail → `describeVerifyContract`, run against `ScriptedVerify` (`fake.test.ts`) and `BunVerify` (`test/bun-verify.contract.test.ts`).
- Progress tail is redacted, Throwing progress callback is ignored → the new cases in `describeVerifyContract` (Task 1, run in Tasks 1 and 2).

**repo-workspace**
- Base revision resolves to a sha, Unknown revision, Temporary worktree at the base, Removal is forced and repeatable, Verify branches are never pushed, Invalid temporary worktree id → `packages/repo-git/src/workspace/repo-workspace.test.ts` (Task 3).

**verify-runner**
- Adapter passes the contract suite, Parent environment stays out, Descendants are stopped on timeout → `packages/repo-git/test/bun-verify.contract.test.ts` (Task 2).
- Start returns before the command ends, Invalid requests are refused, Red, green and cannot-run are distinguished, Wait returns the stored run, Unit run uses the unit worktree, Second run in a busy directory is refused, Concurrent starts → `packages/repo-git/src/verify/runner.test.ts` (Task 4). Invalid requests are also covered in `targets.test.ts`, and Red, green and cannot-run also in `test/verify-runner.e2e.test.ts`.
- Red-on-base run does not touch the change worktree → `runner.test.ts` and `test/verify-runner.e2e.test.ts` (Tasks 4 and 5).
- Unresolvable base cannot run, Cancel during base setup → `runner.test.ts` (Task 4).
- Dependencies are linked, not moved → `runner.test.ts`, `dependency-links.test.ts` and `test/verify-runner.e2e.test.ts` (Tasks 4 and 5).
- Same base and command are run once, Cannot-run is retried, New base commit is run again, In-flight base run is not started twice → `runner.test.ts` (Task 4).
- Cancelled run cannot run, Started then finished → `runner.test.ts` (Task 4).
- A run publishes started, output and finished in order, Pending output is flushed before finish → `runner.test.ts` and `throttle.test.ts` (Task 4).
- Finished run reaches its session, Failed enqueue keeps the run → `runner.test.ts` (Task 4).
- Known tokens never stored → `runner.test.ts` and `test/verify-runner.e2e.test.ts` (Tasks 4 and 5).
- List covers every run of the change, Running rows are closed at start, Cannot-run is logged as a warning → `runner.test.ts` (Task 4).
- Runner resolves from the app container → `tests/web/composition/wire.test.ts` (Task 6). Finished run reaches its session is also covered end to end with the real `InputQueue` in `wire.test.ts`.
- Interrupted runs are recovered at start → `tests/web/composition/compose.test.ts` (Task 6).
