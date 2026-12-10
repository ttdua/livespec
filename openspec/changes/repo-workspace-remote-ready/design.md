## Context

`GitCli.clone` runs `git clone` through `GitExec.run`, which buffers stdout and stderr until exit (`runner.ts`). `ProjectClones.#prepare` awaits it and publishes nothing. The Verify runner already solves the same shape: `verify/throttle.ts` throttles `verify.output` and `publishAfterCommit` publishes without ever throwing. The service has no bus, clock or id source today.

## Goals / Non-Goals

**Goals:**
- Live clone progress and cancel through the `GitPort`, with the contract suite and `InMemoryGit` covering both.
- Events for the UI, throttled and ending at 100 %.

**Non-Goals:**
- The add-project screen; wiring the bus in the composition root.
- Progress or cancel for `fetch` and `push`.
- A `cancelled` `GitErrorCode`.

## Decisions

- **Callback and signal on the port, events in the service.** `clone(..., { signal, onProgress })`. The adapter only parses and reports; `ProjectClones` knows the project and owns throttle and publish. Alternatives (adapter publishes, async iterator) rejected in brainstorm.md.
- **Cancel is `failed` with `details.cancelled = true`.** `GitErrorCode` is closed and shared by every adapter; a new code needs a larger `domain-contracts` change. `ProjectClones` reads the flag to choose outcome `cancelled`.
- **Streaming runner.** `CommandRunner` options gain optional `signal` and `onStderr(chunk)`; the Bun runner forwards chunks while it still collects the full stderr for error mapping, and on abort sends SIGTERM then SIGKILL after the existing grace, reporting `aborted: true` in `CommandResult`. `GitExec.raw` maps `aborted` to the cancelled failure.
- **Parser split on `\r` and `\n`.** Git rewrites its progress line with `\r`; a small pure function keeps a remainder buffer and maps `Counting|Compressing` → `counting` (`Enumerating` has no percent and is ignored; an optional `remote: ` prefix is stripped), `Receiving` → `receiving`, `Resolving` → `resolving`, emitting only on a changed phase or percent.
- **Percent is monotonic.** Phases restart at 0; the contract is "never decreasing within a phase", so the UI shows phase plus percent without a global bar.
- **Forced 100 %.** On success the adapter itself reports `resolving` 100 when git printed no such line (a tiny repo may print none), so the port contract holds for every adapter; the service then publishes it and the finish event follows. The fake does the same.
- **Throttle reuse.** Generalise `createOutputThrottle` is avoided (its payload is a string tail); a 250 ms throttle of progress values lives next to `ProjectClones` with the same push/flush/close semantics and a testable `schedule`. A shared generic throttle is a later refactor if a third user appears.
- **Events are opt-in.** `openProject(..., { signal?, events?: { projectId, host } })`; `signal` works without events. `RepoRef` carries no `ProjectId` or host, so the caller supplies both, and the `bus`, `clock`, `ids` and `schedule` (timer) deps are optional so existing wiring and tests stay valid. Publishing uses `publishAfterCommit`, so a failing bus is logged, never thrown. `repo` in the payload is the `RepoRef` of the catalog (`host`, `owner`, `name`); built from the caller's `host` and the opened `owner` and repository name.
- **Directory cleanup.** Cancel removes the target only when the call created it, as the existing failure path does; the per-clone queue entry is released by the normal finally path.

## Risks / Trade-offs

- A grandchild keeps the pipes after SIGKILL → the existing runner's abandon timer is reused for the abort path.
- Git changes its progress wording → unparsed lines are ignored and the forced 100 % still ends the stream; the real-git test catches a format change.
- `domain-contracts` delta widens the change beyond the issue's capability list → kept to the event catalog and the clone signature only.
- A slow or hung event bus delays `openProject` through the awaited final flush → publish failures are logged by `publishAfterCommit`; a bounded wait is a later change if observed.
- A cancel racing a finishing clone → a signal that aborts after exit changes nothing (specified).
