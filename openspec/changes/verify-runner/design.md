## Context

`brainstorm.md` holds the intent, scope, alternatives and the six product calls. This document covers only how they are built.

Building blocks already in the repo:

- `@livespec/contracts`: `VerifyPort`, `VerifyOutcome`, `redactAndTail`, `OUTPUT_TAIL_BYTES`, the `ScriptedVerify` fake and `describeVerifyContract`. Also the `EventBus`, `publishAfterCommit`, `traced`, `Clock`, `IdGenerator` (`verify-run` and `event` kinds) and the `VerifyRunId` brand.
- `@livespec/repo-git`: `RepoWorkspace` (an `Operation` gives a span, a log entry and the per-clone serial queue), path helpers in `workspace/names.ts`, and `bunCommandRunner` with its allow-listed child environment in `git-cli/runner.ts`.
- `@livespec/store`: `transact` (events are returned after commit), `ModuleMigrations` and `createTestStore`.
- `@livespec/inputs`: `InputQueue.enqueue(raw)`, idempotent by key.
- `@livespec/forge`: `KnownTokens.list()`, the tokens read so far.
- `apps/web` composition: `compose.ts` (migrations, adapters) and `wire.ts` (singletons).

## Goals / Non-Goals

**Goals:** a real `VerifyPort` adapter; a `VerifyRunner` service in `repo-git` covering start, wait, cancel, get, list by change and recover; a temporary base worktree in `RepoWorkspace`; two new catalog events; the composition binding.

**Non-Goals:** the meaning of red or green for a unit, receipts, the `verify-red-on-base` check itself, UI and remote functions, and a project `verify.setup` command (see `brainstorm.md`).

## Decisions

### D1. Layout inside `repo-git`
A new folder `packages/repo-git/src/verify/` holds:
- `bun-verify.ts`: the adapter;
- `runner.ts`: the service;
- `run-repository.ts` and `migrations.ts`: storage;
- `targets.ts`: resolves a run target to a directory;
- `throttle.ts`: throttles output events;
- `dependency-links.ts`: links dependency folders.

Each file has one job. The service only orchestrates them.
Alternative: a new package `@livespec/verify`. Rejected, because the capability map places the `Verify` runner in `repo-git` and the runner needs the workspace internals (paths, the serial queue).

### D2. Adapter: `/bin/sh -c` with an allow-listed environment
`BunVerify` spawns `["/bin/sh", "-c", "exec 2>&1\n<command>"]` in a process group (`detached: true`), with `stdin: "ignore"`. `exec 2>&1` merges stderr into stdout in write order without changing the exit code. An already-aborted signal returns `cancelled` without spawning.
- **Environment.** It uses the allow-list of `git-cli/runner.ts` (`PATH`, `HOME`, `TMPDIR`, `LANG`), extracted as `inheritedEnv()`; git's `childEnv` builds on it and adds `LC_ALL`/`GIT_TERMINAL_PROMPT`, which the verify command does not get. Parent secrets therefore never reach the command, and no new exception to the "only config reads `process.env`" invariant is needed.
- **Outcome mapping.**
  - The directory is missing (checked first): `no-directory`.
  - Exit 127: `not-found`.
  - The spawn throws: `spawn-error`.
  - Our timer fired: `timeout`.
  - Our signal aborted: `cancelled`.
  - Exit 0: green.
  - Any other exit, or termination by a signal the adapter did not send: red.
- **Termination.** The adapter kills the whole process group with `SIGTERM`, then `SIGKILL` after a 500 ms grace. It stops waiting for pipes held by grandchildren, as `bunCommandRunner` does.
- **Output.** It keeps a rolling raw buffer capped at `OUTPUT_TAIL_BYTES` plus the length of the longest secret, so redaction across the cut still works. Each new chunk calls `onOutput(redactAndTail(buffer, secrets))`, and the final tail uses the same function.

Alternative: `Bun.spawn` with an argv array. Rejected, because `Verify` is a shell command line (`bun test x && …`).

### D3. `VerifyRequest.onOutput`
An optional `onOutput?: (tail: string) => void` is added to the port. Callbacks always receive an already-redacted tail, and a callback that throws is ignored. `ScriptedVerify` calls it once with its scripted tail before it resolves. This keeps throttling and events out of the port: the port reports, the runner decides when to publish.

### D4. Run targets and directories
`start` takes a target, never a raw path, so a caller cannot run a command anywhere on disk:
- `{ kind: "change", ref: ChangeRef }` runs in `<clone>/.worktrees/<change>`;
- `{ kind: "unit", ref: UnitRef }` runs in `<clone>/.worktrees/<change>--<unit>`;
- `{ kind: "base", ref: ChangeRef, unit?: string, base: string }` runs in a temporary worktree.

Names are validated with the existing `isName` rules before any work. A base revision is refused when it is empty, starts with `-`, or contains whitespace, control characters, `..` or `:`. This blocks option injection into `git rev-parse` and refspecs. Revision syntax such as `^`, `~` and `@{}` stays allowed: `resolveRef` only reads, and the result is a sha. Paths come from the existing helpers in `names.ts`. The run's `unitId` is the target's unit name, never a separate request field.

### D5. Temporary base worktree in `RepoWorkspace`
Three methods are added, each run through `Operation` with a `repo.<operation>` span and the per-clone serial queue:
- `resolveCommit(ref, rev)` resolves the base to a full sha. The memo key needs the sha, because a branch name moves.
- `openVerifyBase(ref, { id, sha })` adds a worktree at `<clone>/.worktrees/.verify-<id>` on the new branch `livespec-verify/<id>`, cut from the sha.
- `removeVerifyBase(ref, { id })` force-removes that worktree, deletes the branch, and succeeds when they are already gone.

The `id` must match `^[a-z0-9][a-z0-9-]*$` (run ids from the id generator do), else `invalid-name`, so it can never escape the path or form an odd ref. The leading dot and the `livespec-verify/` prefix cannot collide with change names: kebab-case names never start with `.`, and `isPushBranch` refuses the prefix, so the guarded push never pushes it. The change worktree is neither read nor written by git here.

### D6. Dependency links (brainstorm call 1)
`linkDependencies(from, to, names)` creates a symlink `to/<name> → from/<name>` for each of `node_modules`, `.venv` and `vendor` that exists in `from` and is absent in `to`. It is a small port (`DependencyLinker`) with a node `fs` adapter and an in-memory fake, so the runner stays testable with `InMemoryGit`. Removal goes through `git worktree remove --force`, which deletes the links, not their targets. A test checks that the change worktree's `node_modules` survives.

### D7. Run lifecycle in the runner
`start(request)` runs inside a serial queue keyed by project id, so steps 2 to 4 are atomic against other starts of the project, and a slow git operation of one project never blocks another project's start. Busy and memo keys include the project, so a per-project queue is enough. It does, in order:
1. Validate the request: `invalid-request` for an empty command, `timeoutMs` outside 1..86 400 000, a bad target or base revision, or an empty `projectId`/`changeId`.
2. For base targets, resolve the sha and check the memo (D8). When the sha cannot be resolved, insert the run without a sha, record `verify.started` and `verify.finished` (`cannot-run`/`spawn-error`) in one `transact`, publish them, and return the finished run.
3. Resolve the directory. Refuse with `busy` (details: the in-flight run id) when a run in that directory is already in flight. A base run's busy key is its memo key (D8), because its directory is unique per run.
4. Insert the row as `running` with the redacted command, and record `verify.started`, in one `transact`; publish after commit.
5. Return the run.

The background job then:
1. for base targets, opens the base worktree and links dependencies. A failure here finishes the run as `cannot-run` with reason `spawn-error`; an abort before the command starts finishes it as `cancelled` without calling the port;
2. calls `VerifyPort.run` with an `AbortController`;
3. publishes throttled `verify.output`, and flushes any pending tail once the port resolves (D9);
4. records the result and `verify.finished` in one `transact`;
5. publishes after commit, then enqueues the Input (D10);
6. for base targets, removes the base worktree in `finally`.

The background promise never rejects; unexpected errors are logged and the run finishes as `cannot-run`/`spawn-error`.

Other operations:
- `wait(runId)` resolves with the finished run. It reads the stored row when the run is not in flight, so callers such as unit start and finish can await evidence.
- `cancel(runId)` aborts an in-flight run, which finishes as `cancelled`. It fails with `not-found` for an unknown id and `not-running` for a finished run.
- `get(runId)` reads one run; `list({ changeId })` reads every run of a change, ordered by start time then id, in one query.

### D8. Memo for base runs (brainstorm call 2)
The memo key is `(projectId, changeId, unitId, baseSha, command)`. The key includes the change and unit, so `list({ changeId })` always holds the base runs of that change, and one change's result never answers another's. A memo hit returns the newest stored base run with that key and outcome `green` or `red`. It creates no new run, emits no event and enqueues no Input, because the caller already has the result. When a base run with the same key is in flight, `start` fails with `busy` naming its run id, and the caller `wait`s on it. This keeps "no Input for the second caller" explicit instead of silent. `cannot-run` results are never reused.

### D9. Throttled `verify.output`
At most one `verify.output` is published per run per 1000 ms. A newer tail inside the window is held as pending and published when the window closes. When the port resolves, any pending tail is flushed and awaited before the finish transaction, so every `verify.output` precedes `verify.finished` and none follows it. Publishes of one run are chained on one promise so they stay in order. These events are published directly on the bus, not through `transact`, because they are transient progress that nothing projects. The interval is a constructor option (default 1000) so tests can use `ManualClock` timing deterministically.

### D10. `signal` Input
When the request names a `sessionId`, the runner enqueues, after the finish commit:
- class `signal`;
- key `verify:<runId>`;
- text: one line with the outcome, exit code or reason and duration, then the redacted tail in a fenced block.

The Input carries `idempotencyKey`, as `validateNewInput` requires. The runner depends on a narrow `SignalSink` type (the `enqueue` of `InputQueue`) declared in `repo-git` and bound to `InputQueue` in the composition root, so `repo-git` takes no package dependency on `@livespec/inputs`. A failed enqueue, whether an error result or a throw, is logged at `error` and does not change the run, and the idempotent key makes a retry safe.

### D11. Known tokens (brainstorm call 5)
The runner gets `knownSecrets: () => readonly string[]`. The composition root binds it to `forge.knownTokens.list()` plus the telemetry DSN, when one is set. Each run passes `[...knownSecrets(), ...request.secrets]` to the port. Every stored tail, event, Input and log line comes from the redacted port output. The stored command is redacted with `redactAndTail` and the same secrets, but no size limit applies, because a command line written by the caller is otherwise persisted and listed in clear. Logs carry the run id, outcome, exit code and duration, never the tail or the command.

### D12. Storage
Module `verify`, migration `202612110100_verify_create_runs`, table `verify_runs`:
- identity and scope: `id` (pk), `project_id`, `change_id`, `unit_id?`, `session_id?`;
- target: `target_kind`, `target` (JSON of the ref without credentials), `base_sha?`;
- run: `command`, `timeout_ms`, `state` (`running` | `finished`);
- outcome: `outcome?`, `exit_code?`, `signal?`, `reason?`, `duration_ms?`, `output_tail?`;
- times: `started_at`, `finished_at?`.

Indexes are `(change_id, started_at)` and `(project_id, base_sha, command)`. The tables type is `VerifyTables`, and the repository uses Kysely in the style of `packages/usage/src/store`.

### D13. Recovery at start (brainstorm call 4)
`recover()` finds every `running` row and finishes it as `cannot-run`/`cancelled` with `duration_ms` 0 and an empty tail, recording `verify.finished` in the same transaction. For base rows, it calls `removeVerifyBase` from the stored target, and errors there are logged. It enqueues no Input: the session gets state on its next read, and a restart is not a Verify result. The composition root calls it once after wiring, before the app serves requests.

### D13b. Shutdown (added after the final review)
`stop()` aborts every in-flight controller and awaits the `done` promises, bounded at 10 s, then refuses new starts with `stopped`. `wire.ts` binds the runner with `dispose: (r) => r.stop()`, and the runner is bound after the store, so it is disposed first. Without this, `detached` process groups would outlive the app and rows would stay `running` until the next `recover()`.

**Trust note.** The command inherits `HOME` and `PATH`, so a Verify command can read user credentials (for example `~/.config/gh`). Redaction protects stored output, events, Inputs and logs; it does not stop a command that deliberately exfiltrates secrets. Verify commands are written by agents of the user's own change and run with the user's rights, as in pi-livespec.

### D14. Catalog change
`verify.started { runId, changeId, unitId? }` and `verify.output { runId, changeId, tail }` are added to `EventPayloads` and `EVENT_TYPE_KEYS`, giving 26 types together with `specs.exported` from `specs-export` (merged from main). The only exhaustive switch today (`usage/store/facts-projector.ts`) has a default branch, so no other code changes.

### D15. Observability
Spans:
- `verify.start` and `verify.run` (attributes: run id, target kind, outcome);
- `repo.open-verify-base` and `repo.remove-verify-base`;
- each `repo.<operation>` span for the workspace methods follows the existing pattern.

Logs: `info` on finish, `warn` for `cannot-run`, `error` for a failed Input enqueue or a failed base cleanup.

### D16. Composition
`compose.ts` adds `verifyMigrations` and passes `new BunVerify()` and the node `fs` `DependencyLinker`. `wire.ts` binds:
- `VerifyToken` to the adapter;
- `VerifyRunnerToken` to a singleton built from the store, `RepoWorkspace`, the port, the linker, the bus, the clock, ids, the `InputQueue` as `SignalSink`, `knownSecrets`, `Logger` and `Tracer`.

`composeApp` calls `recover()` after wiring.

## Risks / Trade-offs

- [Bun workspace packages in `node_modules` are symlinks back into `packages/`. Through the link they resolve to the change worktree's source, not the base's, so a base run of a monorepo can test change code for workspace packages] → Accepted limit, stated in the spec. External dependencies are what the link is for. A project `verify.setup` command (a later change) can install per worktree instead. Callers in `units-and-evidence` should prefer unit tests whose subject is in the unit's own package files.
- [A dependency folder linked into the base worktree can be mutated by the command, for example a test that writes a cache under `node_modules`] → Accepted: the issue's guarantee covers the change worktree's head, branch, tracked files and status, and those are untouched. Documented in the spec.
- [A command that ignores `SIGTERM` and leaves grandchildren] → Process-group `SIGKILL` after the grace period, and the pipes are abandoned.
- [The memo returns a stale result when the toolchain changed but the sha and command did not] → Accepted for v1, as in pi-livespec; `cannot-run` is never memoised.
- [Restart loses in-flight runs] → `recover()` closes them as `cancelled`, so nothing stays `running` forever.
- [The rolling buffer can split a multi-byte character or a secret at the cut] → `redactAndTail` redacts before truncating and re-aligns to a UTF-8 boundary, and the buffer keeps the longest-secret slack.

## Migration Plan

The change is additive. A new table is created by the module migration on start; rollback drops nothing, and an older build ignores the table. No data migration.

## Open Questions

None.
