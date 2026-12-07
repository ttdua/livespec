# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `adapter-bun-fork`
**Iteration**: `1`
**Applied at**: `2026-12-07T02:50Z`
**Executor**: `subagent-driven-development` (implementer: `superspec.implementer`; task and whole-branch reviewer: `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.adapter-bun-fork`
- **Worktree branch**: `adapter-bun-fork`
- **Feature branch**: `change/adapter-bun-fork`
- **Base branch**: `main`

---

## Commits

- **Range**: `ecf74ea..a118079` (before this receipt commit)
- **Count**: `11`

---

## Tasks

- **Completed**: `14 of 14` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

none

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | ecf74ea..a5e9566 | spec ✅, quality approved | n/a (sequential) |
| 2 | sequential | 77a0aef..7a2621c | spec ✅, quality approved | n/a (sequential) |
| 3 | sequential | 5d2672f..4cc71b5 | spec ✅, quality approved after fix round 1 (package.json row) | n/a (sequential) |
| 4 | sequential | c5e2685..01a2b96 | spec ✅, quality approved | n/a (sequential) |
| final | sequential | ecf74ea..fa8300b, fix wave fa8300b..a118079 | ready to merge: yes (2 minors fixed) | n/a |

Validation: `bun run check` exit 0 in the worktree (50 pass, 0 fail, 16 files). A manual run of `apps/web/build/server` (89.8 MB) alone in an empty dir with `env -i` and `LIVESPEC_FOO=1` confirmed four things: it listened on the chosen port, `/` rendered "Hello, livespec", an `/_app/immutable/` asset returned 200, and `/_livespec/health` returned ok. SIGTERM stopped it.

Deferred minors (final review triaged all as can-defer):
- the e2e `freePort` race;
- the health `content-type` is not asserted;
- the e2e `start()` does not drain stderr;
- `createShutdown` does not handle a `server.stop()` rejection, and graceful stop has no timeout (a note for `app-daemon`);
- the `parsePort` edge cases are untested;
- the README test checks keywords only;
- no direct test asserts the `workspace:*` dependency.

---

## Next step

Run `/opsx-verify`.
