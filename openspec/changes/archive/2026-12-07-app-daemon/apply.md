# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `app-daemon`
**Iteration**: `1`
**Applied at**: `2026-12-07T04:03:15Z`
**Executor**: `subagent-driven-development` (implementer: `superspec.implementer`; task reviewer and final whole-branch reviewer: `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.app-daemon`
- **Worktree branch**: `app-daemon`
- **Feature branch**: `change/app-daemon`
- **Base branch**: `main`

---

## Commits

- **Range**: `acccc60..d83e198`, plus the commit of this receipt
- **Count**: `23` (implementation, fix and tasks-tick commits; no merges)

---

## Tasks

- **Completed**: `15 of 15` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

All internal; no `public` contract changed.

- `InstanceLock` / `acquireInstance` deps: optional `now?: () => number` added, so the wait budget is elapsed time (review finding M1). `removeStaleLock` and `releaseTakeoverLock` are exported `@internal` for tests.
- `runDaemon` / `DaemonDeps`: optional `registry?: ShutdownRegistry` (test isolation) and test-only `instanceWaitMs?: number` added.
- `shutdown.ts`: `defaultRegistry` exported `@internal`, because `runDaemon` uses the registry behind `onShutdown`.
- New internal module `process.ts`: real `isAlive` and `probe`.
- `resolveDataDir` throws on a relative `LIVESPEC_DATA_DIR`, as the contract's "absolute path" requires.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `sequential` | `acccc60..f6f50fd` | approved after 1 fix round | n/a |
| 2 | `sequential` | `6831833..0f70c31` | approved after 1 fix round | n/a |
| 3 | `sequential` | `1a8f489..d9227ce` | approved; minor fixed | n/a |
| 4 | `sequential` | `fdc38df..4251596` | approved | n/a |
| 5 | `sequential` | `29d2b58..5f0ce0a` | approved after 2 fix rounds (accepted residual race, see design Risks) | n/a |
| 6 | `sequential` | `f817da6..02e3264` | approved after 1 fix round | n/a |
| 7 | `sequential` | `91c0e2f..1db9d2f` | approved | n/a |
| final | `sequential` | `df8ed91..d83e198` | whole-branch review: ready for verify; fix wave ADDRESSED | n/a |

---

## Next step

Run `/opsx-verify`. At sync or archive, the living spec `openspec/specs/adapter-bun-fork/spec.md` still names `LIVESPEC_PORT`; the MODIFIED delta replaces it.
