## Why

The application owns evidence: red/green receipts, the merge of a unit into its change and the plan-gate check `verify-red-on-base` all depend on running a unit's `Verify` command and keeping what happened. Today only the `VerifyPort` contract and its fake exist. There is no real adapter, no background run, no record of runs and no way to run on `Base` without touching the change. This change provides that in `repo-git`, so later workflow changes only start runs and read results.

## What Changes

- A Bun `VerifyPort` adapter runs a shell command line in a directory. It has a timeout and cancellation, keeps a redacted output tail of at most 8 KB, and passes the existing `VerifyPort` contract suite.
- A verify runner service starts a run as a background job in a worktree and returns the run at once. It stores the outcome (green, red, or cannot-run with its reason), the exit code or signal, the duration and the redacted tail. Runs can be cancelled, and the runs of a change are listed in one read.
- Runs on `Base` for `verify-red-on-base` use a temporary worktree at the base commit. The ignored dependency folders are linked from the change worktree, and the temporary worktree is always removed afterwards. Results are memoised per project, base commit and command. A base run never changes the change worktree.
- Live progress: `verify.started` when a run starts, throttled `verify.output { runId, tail }` events while it runs, and `verify.finished` at the end.
- When a run names a session, its result is enqueued as a `signal` Input with key `verify:<runId>`.
- Known tokens (connected forge tokens, the telemetry DSN, per-run secrets) never appear in stored output, events, Inputs or logs.
- When the app starts, a run still recorded as running is closed as `cannot-run` with reason `cancelled`.

**Domain event catalog**
- From: a closed catalog of 24 types (23 plus `specs.exported` from `specs-export`); `verify.finished` is the only Verify event.
- To: 26 types after merging main (which added `specs.exported`), adding `verify.started { runId, changeId, unitId? }` and `verify.output { runId, changeId, tail }`.
- Reason: live screens follow a running Verify without polling (`30-platform.md` §1b).
- Impact: non-breaking; exhaustive switches over `DomainEvent["type"]` must handle the new types.

**Verify progress**
- From: `VerifyPort.run` reports output only in its final outcome.
- To: `VerifyRequest` accepts an optional `onOutput(tail)` callback that receives the current redacted tail while the command runs.
- Reason: the runner needs progress for `verify.output`.
- Impact: non-breaking; the fake reports its scripted output once.

## Capabilities

### New Capabilities
- `verify-runner`: the Bun `VerifyPort` adapter, background Verify runs in a worktree or a temporary base worktree, memoised base runs, run records and the one-read list, live Verify events, `signal` Inputs, token redaction, recovery at start and composition binding.

### Modified Capabilities
- `domain-contracts`: the domain event catalog adds `verify.started` and `verify.output`; `VerifyPort` gains optional output progress.
- `repo-workspace`: adds a temporary verify worktree at a base commit and its removal.

## Impact

- `packages/contracts`: event catalog and `EVENT_TYPES`, `VerifyRequest.onOutput`, `ScriptedVerify`, the Verify contract suite.
- `packages/repo-git`: a new `verify/` area (adapter, runner, run repository, migration) and `RepoWorkspace.openVerifyBase` / `removeVerifyBase`; new workspace dependencies `@livespec/store` and `kysely` (pinned version already used in the repo).
- Database: one new table `verify_runs` (module `verify`) in the shared SQLite store.
- `apps/web` composition root: binds `VerifyPort`, the verify runner and the migration, and runs recovery at start.
- Exhaustive switches over domain event types (projectors and live queries) gain the two new types.
