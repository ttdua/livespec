## Design Summary

**Intent.** The application, not an agent, owns evidence (`20-agents.md`, D-rules on evidence). Every red/green receipt, the
merge of a unit into its change (`01-workflow.md` › Worktrees) and the plan-gate check
`verify-red-on-base` (`01-workflow.md` › Phases) depend on one trustworthy way to run a unit's
`Verify` command and keep what happened. This change provides it, in module `repo-git`, as
the capability `verify-runner`. It builds on `repo-workspace` (#28) and on the `VerifyPort`
contract of `domain-contracts`.

**What exists today (cited living requirements).**

- `domain-contracts` › *Verify outcomes*: `VerifyPort.run` never rejects and returns
  `green`, `red` or `cannot-run` (`not-found`, `timeout`, `cancelled`, `no-directory`,
  `spawn-error`); a command that cannot run is never `red`.
- `domain-contracts` › *Verify output tail*: at most 8192 bytes, secrets replaced by
  `[redacted]` before truncation (`redactAndTail`).
- `domain-contracts` › *Port contract suites*: `describeVerifyContract` runs only against
  the fake `ScriptedVerify`; no real adapter exists.
- `domain-contracts` › *Domain event catalog*: closed; `verify.finished { runId, changeId,
  unitId?, outcome }` exists, `verify.started` and `verify.output` do not. Adding them
  **alters this specified requirement** (the catalog grows from 23 to 25 types).
- `repo-workspace` › *Change worktree*, *Unit worktree*, *Worktree folder excluded*,
  *Workspace serialisation per clone*: change and unit worktrees exist, but there is no
  temporary worktree on an arbitrary base commit. This change **adds** one to the
  workspace; existing requirements are not altered.
- `inputs` › *Enqueue an Input*, *Enqueue is idempotent by key*: a `signal` Input with a
  producer key; the spec's own example key is `verify:run-7`.

**What the user gets (goals).**

1. A real `VerifyPort` adapter that runs a shell command line in a directory and passes
   the existing contract suite.
2. A verify runner service that starts a run as a background job and returns its run id
   at once. Each run has a timeout and can be cancelled. When it finishes, the run stores
   its outcome (green, red or cannot-run with reason), exit code or signal, duration and
   the redacted output tail.
3. A run on `Base` for `verify-red-on-base`: a temporary worktree at the base commit, the
   run, then removal of the worktree. The change worktree is never touched. The result
   is memoised, so the same base commit and command are not run twice.
4. Live progress without polling: `verify.started` when a run starts, throttled
   `verify.output { runId, tail }` while it runs, and `verify.finished` at the end.
5. The result reaches the agent: a finished run is enqueued as a `signal` Input for the
   session the caller named, keyed `verify:<runId>`.
6. Runs are evidence: all runs of a change (worktree and base runs) are listed in one read.

**Non-goals (owned elsewhere).**

- Deciding what a red or green run means for a unit (start/finish receipts, refactor units,
  attempts, fix loop, plan lock, the `verify-red-on-base` check itself): `units-and-evidence`.
- Choosing the session to notify, and the timeout value: the caller supplies both.
- UI screens and remote functions: later `ui-*` changes. This change only makes their
  rules possible (events, a list read).
- A project `verify.setup` command: not in the issue; a later change may add it.

**Anti-goals (failure even if it "works").**

- A run that could not start (missing command, timeout, spawn error, missing directory,
  cancelled) recorded or reported as `red`.
- A known token in a stored tail, in an event, in an Input, or in a log or span.
- A base run that moves the head, branch, files or status of the change worktree, or that
  leaves its temporary worktree or branch behind.

**Acceptance (from the issue, settled).** Red, green and cannot-run are distinguished.
Known tokens never appear in stored output. A red-on-base run does not touch the change
worktree.

## Alternatives Considered

### Alternative A: Synchronous runner only (no job, no store)
- **Approach**: expose `VerifyPort` plus a helper that callers await. Callers store the outcome themselves.
- **Pros**: smallest diff; no schema.
- **Cons**: no live events and no list read; every caller (unit start/finish, merge, plan gate) duplicates storage and notification; a long Verify blocks the caller's request.
- **Why not chosen**: contradicts the approved scope (background job, events, `signal` Inputs, runs listed in one read).

### Alternative B: Runner in the workflow layer (`units-and-evidence`)
- **Approach**: postpone the runner service until units exist and build it there.
- **Pros**: knows unit digests and the meaning of red/green.
- **Cons**: `units-and-evidence` is wave 9 and this change is wave 6; the capability map puts the `Verify` runner and receipts in `repo-git`.
- **Why not chosen**: contradicts the breakdown and blocks the merge flow on a later wave.

### Alternative C: Runner service in `repo-git` with its own run records (chosen)
- **Approach**: a real adapter, a runner service that owns run records (background job, cancel, events, Input on finish) and a temporary base worktree added to `RepoWorkspace`.
- **Pros**: one owner for evidence; callers only start runs and read results; meets every approved scope item.
- **Cons**: adds a table and two catalog events; changes two existing specs (`domain-contracts` catalog, `repo-workspace` addition).
- **Why chosen**: see below.

## Agreed Approach

Alternative C. The issue settles the scope and the capability map settles the module. C is
the only shape that delivers background runs, live events, `signal` Inputs and a one-read
list without each caller repeating that work.

## Key Decisions

Settled by the issue (not reopened): background job with timeout and cancel; an exit code
and a redacted tail of at most 8 KB; red-on-base in a temporary worktree, memoised;
cannot-run is never red; results as events that become `signal` Inputs; `verify.started`
and throttled `verify.output` for live screens; the runs of a change in one read.

My calls (correct any at the gate):

1. **Dependencies in the temporary base worktree.** A fresh worktree has no installed
   dependencies. Without them, a test command fails because modules are missing, which
   looks like `red` and would let `verify-red-on-base` pass when it should not.
   Proposal: link the ignored dependency folders (`node_modules`, `.venv`, `vendor`) from
   the change worktree into the base worktree. "Does not touch the change worktree" then
   means that its head, branch, tracked files and status are unchanged.
   Rejected: linking from the main clone (as pi-livespec does), because the livespec main
   clone is never edited and usually has no installed dependencies; and no linking at
   all, which gives the false red above.
2. **Memoisation is persistent.** A finished base run is reused for the same project,
   base commit and command, and the memo survives restarts because it is read from the
   run records. A `cannot-run` base run is never reused.
3. **One running Verify per directory.** A second run in a directory that already has one
   is refused as busy. Two runs in one worktree would interfere with each other.
4. **Restart.** A run still recorded as running when the app starts is closed as
   cannot-run (`cancelled`), because its process did not survive the restart.
5. **Known tokens** come from the application (connected forge tokens, the telemetry DSN),
   not from the caller alone. Redaction applies to the stored tail, `verify.output`
   events, the Input text and logs.
6. **Timeout is the caller's input**, per run. No new app setting. The value comes from
   the workflow or project settings later.

## Open Questions

None. The issue lists none. Decision 1 is the only call that changes behaviour beyond the
issue's text; it is flagged for confirmation at this gate.
