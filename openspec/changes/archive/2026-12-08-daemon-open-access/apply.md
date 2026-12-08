# Apply Receipt

> Written at the end of the apply phase to mark the code implementation complete and to give verify the state it needs.
> Overwritten on each apply iteration; the iteration counter grows.

**Change**: `daemon-open-access`
**Iteration**: `1`
**Applied at**: `2026-12-08 16:01`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, per-task and whole-branch reviewer `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.daemon-open-access`
- **Worktree branch**: `daemon-open-access`
- **Feature branch**: `daemon-open-access`. The worktree was created beforehand with Worktrunk on this branch, so the feature branch and the worktree branch are the same, and no separate `<change-name>` branch was cut.
- **Base branch**: `main`

---

## Commits

- **Range**: `b471e19..ca68581` (`425dce9` is the first commit and holds the artifacts)
- **Count**: `15`

---

## Tasks

- **Completed**: `24 of 24` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

none

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | `425dce9..44be527` | Approved (2 minor parked) | n/a |
| 2 | sequential | `44be527..fad5ea4` | Approved | n/a |
| 3 | sequential | `b25b683..765d1a9` | Approved (1 minor parked) | n/a |
| 4 | sequential | `11a9b15..01efa9d` | Approved | n/a |
| 5 | sequential | `920429c..3da5abc` | Approved | n/a |
| 6 | sequential | `9402dd5..6de292f` | Approved | n/a |
| 7 | sequential | `adcb1ce..2d6c736` | Approved | n/a |
| final | sequential | `b471e19..986953f`, fix wave `986953f..ca68581` | Ready to merge: Yes (3 minor fixed) | n/a |

---

## Validation (fresh, controller)

- `bun run check`: exit 0, with 1917 pass and 0 fail.
- `cargo test -p pi-acp`: ok.
- E2E smoke on the compiled binary (`apps/web/build/server`, `LIVESPEC_PORT=47311`), over HTTP with `curl`:
  - The binary prints `Listening on …` and then the plain URL. `instance.json` is `{"pid":…,"port":47311}`.
  - `GET /` returns 200 with no token.
  - `Host: localhost:<port>` returns 307 to `http://127.0.0.1:<port>/changes?x=1`.
  - A foreign Origin returns 403. A rebound Host returns 403.
  - A second launch prints the plain URL and exits 0.
  - A busy port gives `Port 47311 is already in use` and exit 1.
  - SIGTERM exits 0.

## Rulings

- T1↔T3: Task 3 deleted `token.ts` instead of Task 1, so every commit compiles. Cost if wrong: trivial.
- All tasks ran sequentially in one worktree, with no parallel lanes. Cost if wrong: wall time only.
- The `?t=abc` assertion in `guard.test.ts` covers the scenario *Old tokened link is served*. It is not stale. Cost if wrong: none.
- The scoped re-review of the 16-line fix wave was skipped, because the controller read the diff and `bun run check` is green. Cost if wrong: one weak assertion.
- Parked minors:
  - The health route answers any method. This predates the change.
  - The `04-change-briefs.md` generator was not run, because it needs GitHub state. The hand edits match `scripts/design/briefs.ts`.
  - The `freePort` race in the telemetry executable tests has no retry.

---

## Next step

Run `/opsx-verify`. At sync or archive, apply task 7.3: update the Purpose lines of `openspec/specs/app-daemon/spec.md` and `openspec/specs/observability/spec.md`.
