## Why

Livespec works in the background and decides for the user. When a step fails and the error is swallowed, it continues with a worse result and nobody learns why: failing deciders are replaced by the rules without a log, and an unreadable folder counts as a missing one. `eslint/no-empty` accepts a `catch` block that holds only a comment, so nothing pointed at these places. #276 is merged, so production code is now clearly bounded. This change gives every such place one recorded outcome (issue #281, part of #275).

## What Changes

**Build mode advisor**
- From: when the deciders fail, the rules answer and nothing says so.
- To: the rules still answer, and one warning carries the ids and a code.
- Reason: a failing decider must be noticed.
- Impact: non-breaking.

**Redirect to an answer**
- From: the message is submitted also when the hand-back mark was not set.
- To: only the call that sets the mark submits. The other call returns the stored record.
- Reason: a late redirect could ask the orchestrator an old attempt.
- Impact: non-breaking; a redirect that lost to a later one asks nothing.

**Failed checks of files and folders**
- From: every error counts as "missing".
- To: only `ENOENT` and `ENOTDIR` do. Any other error is logged, recorded or fails the operation.
- Reason: a permission problem looked like an absent file.
- Impact: an operation that went on with a wrong assumption can now fail visibly, for example the launch of a sandboxed session or a base `Verify` run.

**Clean-up after a failure**
- From: a failed clean-up of a failed start or request is dropped.
- To: it is reported, and the original error still wins.
- Impact: non-breaking.

**Lost output, progress and log forwarding**
- From: dropped.
- To: logged, at most once per run, clone or outage where it could repeat.
- Impact: non-breaking.

Also in this change:

- No `catch` block handled here needs a comment to pass `no-empty`. Blocks assigned to #282 keep theirs until that change.
- 32 sites stay silent with the owner's approval. Four of them need an entry in `lint/exceptions.json`; `design.md` proposes the text.
- The unused `pathExists` of `@livespec/repo-git` is removed.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `orchestrator`: *User redirect to an answer* lets only the call that sets the mark submit.
- `composition-root`: *Composition failure cleanup* and *Request scope per HTTP request* report a failed clean-up; new requirement for the advisor's fallback.
- `observability`: *Daemon log forwarding* notes a failure in the local file; new requirement that a failed capture does not lose the log line.
- `app-daemon`: new requirements for a failed clean-up of a failed start and for instance files that cannot be read.
- `session-sandbox`: new requirements for host paths that cannot be checked, for those a session can start without, and for failures of the sandbox's own steps.
- `session-pool`: new requirements for a failed trigger text read and a failed close of an agent session.
- `skill-library`: *Project-dir preconditions* covers a place that cannot be checked; new requirement for unreadable agent skill folders.
- `mcp-library`: new requirement for a probe process that cannot be killed.
- `repo-workspace`: new requirements for failed clone progress reports and a failed clean-up of a clone.
- `verify-runner`: *Dependency links in the base worktree* covers a folder that cannot be checked; new requirement for lost `Verify` output.
- `ship-and-merge`: new requirement that every failed issue step is reported (added on 2026-12-25 with the owner's approval, for code that #414 brought to `main` during this change).

`fix-loop` (*Failed steps*) and `inputs` (*Read from session updates*) already require the logs this change adds, so they have no delta.

## Impact

- Code: `apps/web` (composition, daemon, four hooks, one remote function) and the packages `orchestrator`, `repo-git`, `session-pool`, `skills`, `mcp-library`, `fix-loop`, `inputs`, `telemetry`, `logging`, `store`, `decider-system-one`.
- Internal constructors: `GitCli`, `BunVerify`, `sdkMcpProbe`, `createAgentSandbox` and `fsAgentSkillScanner` take a required logger, so their tests change mechanically.
- No new dependency, no migration, no change of a stored format, a remote function or the command line.
- Follow-ups: #282 (shared helpers), #416 (lint rule), #417 (ignored `Result` values).
