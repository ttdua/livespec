# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `app-config`
**Iteration**: `2`
**Applied at**: `2026-12-07 15:48`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.app-config`
- **Worktree branch**: `app-config`
- **Feature branch**: `change/app-config`
- **Base branch**: `main`

---

## Commits

- **Range**: `220dd2a..7fb6c18`, plus receipt commits
- **Count**: `14` implementation commits (iteration 1: `220dd2a..a6f3855`, 5; iteration 2: `2278be2..7fb6c18`, 9)

---

## Tasks

- **Completed**: `19 of 19` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `@livespec/config/testing`: also exports `type DeepPartial<T>`, which test callers (`tests/web/daemon/daemon.test.ts`) use to type `testAppConfig` overrides. It is type-only and additive, and it is recorded in the plan.md Contracts row. (iteration 1)
- `AtomicFs` (internal): gains an optional `syncDir(dir): Promise<void>` so that the parent directory is fsynced after the rename (durability of the rename). A failure there is ignored. Recorded in the plan.md Contracts row. (iteration 2)

---

## Lanes

All tasks ran sequentially on `app-config`. Tasks 2 and 3 could have run in parallel, but both touch `bun.lock`.

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `sequential` | `220dd2a..fdba1a1` | spec ✅, quality: 1 Important ruled (whitespace-only free-form strings stay accepted, as approved at the final gate), 4 Minor deferred | n/a |
| 2 | `sequential` | `fdba1a1..c300a0b` | spec ✅, Approved | n/a |
| 3 | `sequential` | `c300a0b..b888a99` | spec ✅, Approved | n/a |
| 4 | `sequential` | `b888a99..a6f3855` | spec ✅, Approved | n/a |

**Final whole-branch review** (`220dd2a..a6f3855`): Ready to merge. No Critical or Important findings. The deferred Minors can wait:
- the scan misses destructured `process` reads;
- the parent dir is not fsynced after rename;
- `patch()` is not wrapped in try/catch;
- type casts in `merge.ts` and `load.ts`.

**Validation**: `bun run check` passes (typecheck, lint, format:check, test, build) at `a6f3855`.

---

## Iteration 2: fix wave

The user chose to fix every verify warning and deferred minor now. The fix wave ran as one implementer (`superspec.implementer`) with one scoped re-review (`superspec.task-reviewer`). The re-review verdict was Pass with notes, 13/13 items ADDRESSED. Its two notes were fixed in `7fb6c18`.

| Item | Commit |
|---|---|
| F1: `patch()` errors never surface library text (secret safety) | `3672ce5` |
| F5: empty unknown section refused; F6: tighter removal test | `f259b99` |
| F3 (verify W2): sample rate accepts `.5` | `8a86335` |
| F4: fsync parent dir after rename | `f1ed77a`, `7fb6c18` |
| F7: `--port --no-open` pinned (one `argv` issue, no settings) | `4422529` |
| F8: executable test, second launch ignores `LIVESPEC_PORT` | `fa966c6` |
| F2 (verify W1): invariant scan catches bracket access, destructuring and `node:process` | `39a1171` |
| R1–R4: casts removed, `PORT_FIELD` const, `import type` | `37d83c5` |
| `SECTIONS` shared | `7fb6c18` |

Remaining deferred items, with an owner:
- `storage.busy_timeout_ms` is not yet applied to the store. Owner: `composition-root` #72; noted on that issue.
- Whitespace-only free-form strings are accepted, as the user approved at the final gate. Revisit in `ui-settings-library` #64, whose form writes them.

**Validation**: `bun run check` exit 0, 533 pass, 0 fail at `7fb6c18`. The implementer ran it, and verify re-runs it fresh.

## Next step

Run `/opsx-verify`.
