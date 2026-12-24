# Apply Receipt

**Change**: `ship-and-merge`
**Iteration**: `1`
**Applied at**: `2026-12-24 13:31`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, reviewer `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.ship-and-merge`
- **Worktree branch**: `ship-and-merge`
- **Feature branch**: `change/ship-and-merge`
- **Base branch**: `main`

---

## Commits

- **Range**: `1c86ac1a..69b45c98` (the commit of this receipt follows)
- **Count**: `56`

---

## Tasks

- **Completed**: `35 of 35` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `PullRequest.fromFork?: true` (public, new) and the test hook `InMemoryForge.openForkPull`: a fork can open a pull request from a branch with a change's name, and the application would have adopted or closed it. Decided by the owner on 2026-12-24.
- `GitPort.changedPaths(dir, ref)` (public, new): the paths a commit changed, because the message of the `specs/` export can be copied. Decided by the owner on 2026-12-24.

---

## Spec changes during apply

- "Pull request text": closing keywords are also replaced through Markdown markup and before `GH-n`; the squash title's own number is no issue reference.
- "Publishing survives failures and stops" and the forge specs: pull requests from forks are never used, changed or closed.
- "Merge command": refused with `head-moved` when the branch holds a commit the approval does not cover.
- "Only approved work is published": a commit counts as the application's export only when it changes nothing outside `specs/`.
- "Shipment events": one event when the checks answer changes by time alone.
- "Squash merge": the message is `No linked issue.` when there is no `Refs` line.
- "GitHub required checks": a 403 whose message names a rate limit fails the call.

---

## Rulings by the controller

| Ruling | Decision | Cost if wrong |
|---|---|---|
| R2 | Required-check reads and deletes decide on HTTP 403/404, not on error codes | small rework in `packages/forge` |
| R3 | Gitea's glob uses a bounded matcher, not a RegExp | about 40 lines more than needed |
| R5, R6 | A closing keyword is defused up to 200 non-alphanumeric characters before a reference | a harmless `Refs` |
| R7 | A returned change raises the shipment version without `shipment.changed` | one extra event |
| R8 | A commit that slips in during a push is not kept from being pushed; it cannot be merged | it is visible on the pull request |
| R9 | Wait detail of a pull request closed on the forge: `PR #7 needs a new Ship gate` | one text |
| R10 | The closing comment carries one marker per merged change it names | one extra comment |
| R11, R12 | `packages/repo-git`: only a missing folder counts as gone; a present folder with an unreadable status is `dirty` | a leftover folder and a warning |
| R13 | A head the approval does not cover answers `head-moved` | a less precise code for the UI |
| R14 | A squash without linked issues sends `No linked issue.` | one needless line |
| R15, R16 | Every git command reads the stored history: replacement refs, grafts and the commit-graph file are ignored | slower history reads in very large repositories |

R1 and R4 (order of the GitHub recording) are closed: recorded on `ttdua/livespec-forge-sandbox` with the owner's consent.

---

## Known gaps

- Outside shipping, some revisions are still short branch names, which a tag of the same name takes over: `unit-workspace.ts:110`, `reviews-adapters.ts:114`, `worktree-lifecycle.ts:65` and `:79`, and `origin/<branch>` in `integration.ts:99` (a landing then stops as `unrecorded`; nothing wrong is merged). Not tracked by an issue yet.
- Minor, tracked: repeated error log of a main clone that cannot be updated (#364); stopping waits for the running synchronisation (#365); only the first 100 GitHub commit statuses are read (#366); unused members and copied constants (#367); a commit made between the clean-up's check and the removal (#238). Not tracked: a git list entry can be pruned before another folder is refused.
- An export can still take in a file written while it runs; that commit then does not count as the export and needs a new Ship gate.
- `ShippingService.merge` has no caller in the application until #55.

---

## Validation on 69b45c98

- `task check`: exit 0 (unit: 9487 pass, 4 skip, 0 fail). An earlier run on e7edbc75 had one timeout in `tests/web/session-pool-acceptance.test.ts` under heavy load; it did not repeat.
- `task test:os`: exit 0. `task e2e:journeys:replay`: exit 0 (176 pass, 220 replayed).
- Playwright checks (`task e2e:playwright`) were not run.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `ship-and-merge--task-1` | `1c86ac1a..fc7ff31b` | approved | `c765dbe5` |
| 2 | `ship-and-merge--task-2` | `1c86ac1a..1c5743ac` (2.6 recorded in lane 7) | approved after 1 fix round | `1ea02d13` |
| 3 | `ship-and-merge--task-3` | `1c86ac1a..8f86b79e` | approved | `20ce23e2` |
| 4 | `ship-and-merge--task-4` | `929ad4be..4b5f5589` | approved | `1036219b` |
| 5 | `ship-and-merge--task-5` | `577290c3..2764ed1a` | approved after 1 fix round | `b8c0695f` |
| 6 | `ship-and-merge--task-6` | `9294fdc6..0cbb21c8` | approved after 1 fix round | `5f7f8045` |
| 7 | `ship-and-merge--task-7` | `c16b1d3f..5392b4a2` | approved after 2 fix rounds | `ab0e4a1c` |
| 8 | `ship-and-merge--task-8` | `5a34fc95..d8fc7159` | approved after 2 fix rounds | `1a340613` |
| 9 | `ship-and-merge--task-9` | `d97c5394..c4a3d217` | approved after 1 fix round | `78793269` |
| Final wave | sequential | `07673d30..c534ea81` | approved | - |
| Export commit gap | sequential | `7ad85b8d..69b45c98` | approved after 1 fix round | - |

The whole-branch review of `1c86ac1a..e7edbc75` found 0 Critical and 3 Important; the final wave fixed all three.

---

## Next step

Run `/opsx-verify`.
