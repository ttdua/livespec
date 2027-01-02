# verify-runner Specification

## Purpose

Defines the application's runner for a unit's `Verify` command in `@livespec/repo-git`:
- the Bun `VerifyPort` adapter;
- background runs in a change worktree, a unit worktree, or a temporary worktree on `Base` with linked dependency folders, never touching the change worktree;
- red, green and cannot-run evidence stored as `verify_runs` records with a redacted output tail, listed per change in one read;
- memoised base runs for `verify-red-on-base`;
- live `verify.started`, throttled `verify.output` and `verify.finished` events, and the `signal` Input for the change's session;
- redaction of known tokens, cancellation, recovery of interrupted runs at start, shutdown on scope disposal, observability and the composition binding.

## Requirements

### Requirement: Bun Verify adapter
`@livespec/repo-git` SHALL provide `BunVerify`, a `VerifyPort` adapter. It runs the command line with `/bin/sh -c` in the request's directory, with standard input closed and standard output and error combined. It maps exits as the `VerifyPort` contract defines: 127 is `not-found`, a failed spawn is `spawn-error`, 0 is `green`, and any other exit or a signal the adapter did not send is `red`. It SHALL pass the `VerifyPort` contract suite.

#### Scenario: Adapter passes the contract suite
- **WHEN** `task test:unit` runs
- **THEN** `describeVerifyContract` runs against `BunVerify` with shell fixture commands in a temporary directory and passes

### Requirement: Verify child environment
The command SHALL get only the allow-listed environment of the git runner: `PATH`, `HOME`, `TMPDIR` and `LANG`. No other variable of the parent process MUST reach it.

#### Scenario: Parent environment stays out
- **WHEN** the parent process has `LIVESPEC_TEST_SECRET=s3cret` set and a command prints its environment
- **THEN** the output tail does not contain `s3cret`

### Requirement: Verify process termination
On timeout or cancellation, the adapter MUST terminate the command's whole process group. It MUST resolve even when a descendant keeps the output pipes open. The adapter SHALL arm the command's timeout through the `Timers` port, the runtime's timers unless it is given others.

#### Scenario: Descendants are stopped on timeout
- **WHEN** a command starts a background `sleep` that keeps the output open and records its process id, and the timeout expires after that id is recorded
- **THEN** the outcome is `cannot-run` with reason `timeout`, it resolves within one second of the timeout expiring, and no process of that group is left running

#### Scenario: A process ignoring TERM is stopped on timeout
- **WHEN** a command and its background child both ignore `TERM` and record their process ids, and the timeout expires after both ids are recorded
- **THEN** the outcome is `cannot-run` with reason `timeout`, and neither recorded process is left running

### Requirement: Verify runner package surface
`@livespec/repo-git` SHALL export a `VerifyRunner`, the `verify` module migrations and the `VerifyTables` type. The runner offers `start`, `wait`, `cancel`, `get`, `list` and `recover`. `start` MUST return the new or reused run without waiting for the command.

#### Scenario: Start returns before the command ends
- **WHEN** a run of a command scripted to take 5000 ms is started with a fake `VerifyPort` whose run is still pending
- **THEN** `start` resolves with a run in state `running` before the fake run resolves

### Requirement: Verify run targets
A run request SHALL name:
- the project id and the change id;
- an optional session;
- the target: the change worktree (change name), a unit worktree (change and unit names), or `Base` (change name, optional unit name and a base revision of the change's clone);
- the command, the timeout in milliseconds and extra secrets.

The unit id of a run SHALL be the unit name of its target, when it has one. The runner MUST NOT accept a raw directory.

#### Scenario: Unit run uses the unit worktree
- **WHEN** a run of unit `form` of change `add-login` is started
- **THEN** the port is called with directory `<clone>/.worktrees/add-login--form`

### Requirement: Verify request validation
`start` MUST refuse a request with `invalid-request` and store nothing when:
- the command is empty or only whitespace;
- the timeout is not an integer from 1 to 86 400 000;
- the project or change id is empty;
- a change or unit name in the target is not a valid change or unit name;
- a base revision is empty, starts with `-`, or contains whitespace, a control character, `..` or `:`.

#### Scenario: Invalid requests are refused
- **WHEN** runs are started with an empty command, a timeout of 0, unit name `Form`, and base revisions `--output=x` and `main:x`
- **THEN** each result is an error with code `invalid-request`, no run is stored, no event is published and no git call is made

### Requirement: Verify outcomes are recorded
When a run ends, the runner SHALL store:
- its outcome: `green`, `red`, or `cannot-run` with the reason the port returned;
- its exit code and signal for `red`, and exit code 0 for `green`;
- its duration;
- its output tail (empty while the run is `running`);
- its finish time;
- the state `finished`.

A command that cannot run MUST be stored and reported as `cannot-run`, never as `red`.

#### Scenario: Red, green and cannot-run are distinguished
- **WHEN** runs of a command that exits 0, a command that exits 3, a missing command and a command slower than its timeout finish
- **THEN** the stored outcomes are `green` with exit code 0, `red` with exit code 3, `cannot-run` with reason `not-found`, and `cannot-run` with reason `timeout`

#### Scenario: Wait returns the stored run
- **WHEN** `wait` is called for a run that is in flight and again after it finished
- **THEN** both calls resolve with the same finished run

### Requirement: Verify run in a worktree
A run with a change target SHALL run in `<clone>/.worktrees/<change>`, and a run with a unit target in `<clone>/.worktrees/<change>--<unit>`. A missing worktree MUST end the run as `cannot-run` with reason `no-directory`. While a run is in flight in a directory, another run in that directory MUST be refused with `busy`, whose details name the in-flight run id. `start` calls SHALL be serialised, so two concurrent starts never both pass this check.

#### Scenario: Second run in a busy directory is refused
- **WHEN** a run of change `add-login` is in flight and another run of change `add-login` is started
- **THEN** the second result is an error with code `busy` naming the first run id, and no second run is stored

#### Scenario: Concurrent starts
- **WHEN** two runs of change `add-login` are started without awaiting the first
- **THEN** exactly one is stored and the other is an error with code `busy`

### Requirement: Verify run on Base
A run with a `Base` target SHALL resolve the base revision to a commit sha in `start` and run the command in a temporary verify worktree at that sha. It SHALL remove the temporary worktree when the run ends, whatever the outcome. The run MUST NOT change the change worktree's head, branch, tracked files or status.

#### Scenario: Red-on-base run does not touch the change worktree
- **WHEN** change `add-login` has an uncommitted file and a commit ahead of `main`, and a base run on `main` of a command that writes a file and exits 1 finishes
- **THEN** the outcome is `red`, the change worktree's head, branch, file list and status equal those before the run, and no temporary worktree or `livespec-verify/` branch is left

### Requirement: Base run setup failures
When the base revision cannot be resolved, `start` SHALL store the run without a base sha and finish it at once as `cannot-run` with reason `spawn-error`. When the temporary worktree cannot be opened, the run MUST end the same way. A cancel before the command starts MUST end the run as `cannot-run` with reason `cancelled`.

#### Scenario: Unresolvable base cannot run
- **WHEN** a base run on revision `no-such-branch` is started
- **THEN** `start` returns a run that is `finished` as `cannot-run` with reason `spawn-error`, `verify.started` and `verify.finished` are published, and no temporary worktree is left

#### Scenario: Cancel during base setup
- **WHEN** a base run is cancelled while its temporary worktree is being opened
- **THEN** the command never runs, the run finishes as `cannot-run` with reason `cancelled`, and no temporary worktree is left

### Requirement: Dependency links in the base worktree
Before a base run, the runner SHALL link each of `node_modules`, `.venv` and `vendor` at the root of the change worktree, when it exists there and is absent from the temporary worktree. A folder that cannot be checked for another reason than being absent MUST end the run as `cannot-run` with reason `spawn-error`. Removing the temporary worktree MUST NOT remove the contents of the linked folders. A workspace package that `node_modules` links back into the repository resolves to the change worktree's source; this limit is accepted until a project setup command exists.

#### Scenario: Dependencies are linked, not moved
- **WHEN** the change worktree has `node_modules/pkg/index.js`, and a base run of `test -f node_modules/pkg/index.js` finishes
- **THEN** the outcome is `green`, and `node_modules/pkg/index.js` still exists in the change worktree

#### Scenario: Dependency folder that cannot be checked
- **WHEN** the change worktree cannot be entered for lack of permission and a base run is started
- **THEN** the run ends as `cannot-run` with reason `spawn-error`, a warning with the run id is logged, and the command never runs

### Requirement: Base runs are memoised
A base run SHALL reuse a stored base run with the same project, change, unit, base commit sha and command that finished as `green` or `red`. A reused run MUST be returned as it is, with no new run, event or Input. A `cannot-run` base run MUST NOT be reused. The memo SHALL be read from the stored runs, so it survives a restart. A base run in flight with the same key MUST make `start` fail with `busy` naming its run id.

#### Scenario: Same base and command are run once
- **WHEN** two base runs on `main` with the same command are started one after the other, the first finishing `red`
- **THEN** the port ran once and both calls return the same run id

#### Scenario: Cannot-run is retried
- **WHEN** a base run finishes as `cannot-run` with reason `timeout`, and the same base run is started again
- **THEN** the port runs a second time with a new run id

#### Scenario: New base commit is run again
- **WHEN** a base run on `main` finishes, a commit lands on `main`, and the same base run is started
- **THEN** the port runs again

#### Scenario: In-flight base run is not started twice
- **WHEN** a base run on `main` is in flight and the same base run is started
- **THEN** the second result is an error with code `busy` naming the first run id, and the port ran once

### Requirement: Verify cancellation
`cancel(runId)` SHALL abort an in-flight run, which then finishes as `cannot-run` with reason `cancelled`. It MUST fail with `not-found` for an unknown run id and with `not-running` for a finished run.

#### Scenario: Cancelled run cannot run
- **WHEN** a slow run is started and cancelled
- **THEN** the run finishes as `cannot-run` with reason `cancelled`, and a second `cancel` is an error with code `not-running`

### Requirement: Verify start and finish events
Starting a new run SHALL store it as `running` and record `verify.started` (run id, change id, unit id) in one transaction, then publish it after commit. Finishing a run SHALL store the result and record `verify.finished` (run id, change id, unit id, outcome) in one transaction, then publish it after commit.

#### Scenario: Started then finished
- **WHEN** a run of a command that exits 0 finishes
- **THEN** the bus received `verify.started` and then `verify.finished` with outcome `green`, both with the run's id and change id

### Requirement: Throttled Verify output events
While a run is in flight, the runner SHALL publish `verify.output` with its run id, change id and current output tail at most once per throttle interval (default 1000 ms). When the run ends with a newer tail not yet published, the runner SHALL publish it before `verify.finished`. Every `verify.output` of a run MUST be published before its `verify.finished`, and none after.

#### Scenario: A run publishes started, output and finished in order
- **WHEN** a run whose command prints three chunks within one throttle interval finishes `green`
- **THEN** the bus received `verify.started`, then at least one and at most two `verify.output` events whose last tail holds all three chunks, then `verify.finished` with outcome `green`, all with the same run id

#### Scenario: Pending output is flushed before finish
- **WHEN** a run prints a chunk, then a second chunk within the same throttle interval, and finishes before the interval ends
- **THEN** the last `verify.output` before `verify.finished` holds both chunks, and no `verify.output` for that run is published after `verify.finished`

### Requirement: Verify result as a signal Input
When a run names a session and finishes, the runner SHALL enqueue for that session a `signal` Input, after the finish commits. The Input has key `verify:<runId>`. Its text names the run id, the outcome, the exit code or reason and the duration, followed by the output tail. A failure to enqueue MUST be logged at `error` and MUST NOT change the stored run. A run without a session enqueues nothing.

#### Scenario: Finished run reaches its session
- **WHEN** a run for session `s-1` finishes `red` with exit code 3
- **THEN** one `signal` Input with key `verify:<runId>` is queued for `s-1`, and its text contains `red` and `3`

#### Scenario: Failed enqueue keeps the run
- **WHEN** a run for a session finishes and the Input enqueue fails
- **THEN** the run is stored as finished and one `error` log entry names the run id

### Requirement: Known tokens are redacted
Each run SHALL redact the app's known tokens and the request's extra secrets: the connected forge tokens read so far, and the telemetry DSN when one is set. Neither the stored command, the stored output tail, any `verify.output` event, the `signal` Input text, nor any log field or span attribute of the runner MUST contain such a token; the command SHALL be stored with the same redaction. Logs and spans MUST NOT contain the command or the output tail.

#### Scenario: Known tokens never stored
- **WHEN** the known tokens hold `ghp_known` and a run for a session of command `X=ghp_known sh -c 'echo $X extra-1'` with request secret `extra-1` finishes
- **THEN** neither the stored command, the stored tail, any published `verify.output` tail, the Input text, nor any recorded log or span contains `ghp_known` or `extra-1`

### Requirement: Runs of a change in one read
`list({ changeId })` SHALL return every run of the change, from worktree and base targets, in state `running` or `finished`. Runs are ordered by start time and then by run id, with their target, command, outcome fields and output tail. The list is read with one database query. `get(runId)` SHALL return one run or fail with `not-found`.

#### Scenario: List covers every run of the change
- **WHEN** change `add-login` has a finished unit run, a finished base run and a running change run, and another change has one run
- **THEN** `list` for `add-login` returns exactly those three runs in start order, and one database query was made

### Requirement: Recovery of interrupted runs
`recover()` SHALL finish every run stored as `running` as `cannot-run` with reason `cancelled`, duration 0 and an empty output tail. It SHALL record `verify.finished` for each one and remove the temporary worktree of each base run. It MUST NOT enqueue an Input. A failed removal MUST be logged and MUST NOT stop the recovery of other runs.

#### Scenario: Running rows are closed at start
- **WHEN** the store holds a `running` change run and a `running` base run, and `recover` runs
- **THEN** both are `finished` with `cannot-run`/`cancelled`, two `verify.finished` events are published, the base run's temporary worktree is removed, and no Input is queued

### Requirement: Verify runner observability
`start` SHALL run in a span named `verify.start`, and each background run in a span named `verify.run` with the run id, target kind and outcome as attributes. A finished run SHALL be logged at `info`, and at `warn` when it cannot run, with run id, outcome, exit code or reason, and duration. A failed temporary worktree removal SHALL be logged at `error`.

#### Scenario: Cannot-run is logged as a warning
- **WHEN** a run of a missing command finishes with a recording logger and tracer
- **THEN** one `warn` entry carries the run id and reason `not-found`, and a `verify.run` span has attribute outcome `cannot-run`

### Requirement: Verify runner shutdown
`stop()` SHALL abort every in-flight run and wait for each to finish, bounded by a time limit, so each is stored as `cannot-run` with reason `cancelled` and its command's process group and temporary worktree are gone. After `stop`, `start` MUST fail with `stopped`. Disposing the app scope SHALL call `stop()` before the store closes.

#### Scenario: Stop cancels in-flight runs
- **WHEN** a slow run is in flight and `stop` is called, then a run is started
- **THEN** the first run is `finished` as `cannot-run` with reason `cancelled`, and the start is an error with code `stopped`

#### Scenario: Scope disposal stops the runner
- **WHEN** the app scope is disposed while a run is in flight
- **THEN** the run is stored as `cannot-run` with reason `cancelled` before the store closes

### Requirement: Verify composition binding
The composition root SHALL:
- add the `verify` migrations to the store;
- bind `VerifyPort` to `BunVerify` and the dependency linker to its file system adapter;
- bind `VerifyRunner` to a singleton built from the store, `RepoWorkspace`, the bound `VerifyPort`, the dependency linker, `EventBus`, `Clock`, `IdGenerator`, `InputQueue`, `Logger` and `Tracer`, with known tokens from the forge known tokens and the telemetry DSN;
- call `recover()` once before the app serves requests.

#### Scenario: Runner resolves from the app container
- **WHEN** the app container is built with test adapters and `VerifyRunnerToken` is resolved twice
- **THEN** the same `VerifyRunner` instance is returned

#### Scenario: Interrupted runs are recovered at start
- **WHEN** the database holds a `running` verify run and the app is composed
- **THEN** after composition that run is `finished` with `cannot-run`/`cancelled`

### Requirement: Lost Verify output is logged
When the output of a command can no longer be read, the output read so far SHALL be kept, the outcome SHALL NOT change, and a warning SHALL be logged. An output listener that throws MUST NOT affect the run and SHALL be logged once per run. An output event that cannot be built SHALL be logged as a warning with the run id. These logs MUST NOT hold output of the command.

#### Scenario: Output stream breaks
- **WHEN** reading the output fails after the first chunk and the command exits 0
- **THEN** the outcome is `green`, the tail holds the first chunk, and one warning without output is logged

#### Scenario: Throwing output listener
- **WHEN** the output listener throws on each of three chunks
- **THEN** the outcome does not change and one warning is logged

#### Scenario: Failed output event
- **WHEN** building one `verify.output` event throws
- **THEN** one warning has the run id, and the run finishes

### Requirement: Runs read inside a caller's transaction
The package SHALL export the read of a change's runs through a caller's unit of work, reading only through it, with the order and fields of "Runs of a change in one read".

#### Scenario: Same runs as the runner
- **WHEN** the runs of a change with a finished base run and a running one are read through a unit and with `list`
- **THEN** both give the same runs in the same order
