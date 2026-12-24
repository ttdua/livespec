# Apply Receipt

**Change**: `ship-and-merge`
**Iteration**: `3`
**Applied at**: `2026-12-24 22:37`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, reviewer `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.ship-and-merge`
- **Worktree branch**: `ship-and-merge`
- **Feature branch**: `change/ship-and-merge`
- **Base branch**: `main`

---

## Commits

- **Range**: `0ac52879..cdfa220c` (the commits of this receipt follow)
- **Count**: `105`
- **Iteration 1**: `0ac52879..441fd5c4`; **iteration 2**: `ffccab26..405784b5`; **iteration 3**: `3d187a9d..cdfa220c`
- **Rebase**: on 2026-12-24 both branches were rebased onto `main` three times, to `1dc161e6`, `b16474c6` and `65141b3e`; only the first had conflicts, the last added only `AGENTS.md`. Rulings, gaps, validation and lanes below, and older `verify.md` reports, name the commits before; the local branches `backup/*ship-and-merge-before-rebase` and `backup/*ship-and-merge-before-rebase-3` keep them.

---

## Tasks

- **Completed**: `48 of 48` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `PullRequest.fromFork?: true` (public, new) and the test hook `InMemoryForge.openForkPull`: a fork can open a pull request from a branch with a change's name, and the application would have adopted or closed it. Decided by the owner on 2026-12-24.
- `Shipment.approvalWaiting?: true` on the stage `merging` (public) and the column `shipment.approval_waiting` (schema, in the unreleased migration `202701050000_shipping_create_shipments`): an approval that waits for a running merge is no problem, and the board showed it as blocked. Decided by the owner on 2026-12-24.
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

## Fix iteration 2

Source: `verify.md` of iteration 1 (C1, W1 to W7). The owner chose to fix all of them.

| Item | Root cause | Fix |
|---|---|---|
| C1 | A later attempt stored whatever branch head it found | An approval without a known head covers nothing and needs a new Ship gate |
| C1, found in review | The same through an `unrecorded` shipment, an approval during a merge or landing, a head read only after waiting in the queue, and a commit made during a forge search | The head is read once per approval, before the queue; coverage is checked directly before the push |
| W1 | `Refs` lines came from the stored links only | They use the same issue set as closing |
| W2 | A RegExp with a gap limit | A linear scanner over markup, HTML and character references |
| W3 | Only open pull requests were searched | One merged into the integration branch at the branch head is found and landed |
| W4 to W6 | Missing or weak tests | A technical check (e2e Army) and full assertions |
| W7 | D12 and the behaviour of `packages/repo-git` not written down | D12 corrected; delta spec `repo-workspace` added |

Spec changes: "Shipment record", "Shipment events", "Only approved work is published", "Approval after the pull request was merged", "Publishing survives failures and stops", "Squash merge", "Pull request text", "Shipping status reasons"; new delta `repo-workspace`.

---

## Fix iteration 3

Source: `verify.md` of iteration 2 (W1, W2). The owner chose to fix both. No contract or schema change.

| Item | Root cause | Fix |
|---|---|---|
| W1 | Only `not-found` counted as an unreadable status; the clean-up stopped before the remote deletion | Every failed status of an existing folder is `dirty`; both clean-up steps are tried and every failure is reported; a status that timed out fails the step, so it is repeated |
| W2 | `not-found` for a stored pull request was a failed read for ever | It counts as closed while the forge lists the open items of the repository; one stored as merged is kept until a new approval leaves it behind |
| Found in review | A lost access was taken for "gone": the abandon clean-up ended as done with the pull request open | One rule for "gone" (`is-gone.ts`) in every step |

Spec changes: "Watching pull requests", "Approval after the pull request was merged", "Clean-up after a merge", "Clean-up after an abandon", and "Worktree cleanup" in `repo-workspace`; design D12a.

---

## Rulings by the controller

| Ruling | Decision | Cost if wrong |
|---|---|---|
| R2 | Required-check reads and deletes decide on HTTP 403/404, not on error codes | small rework in `packages/forge` |
| R3 | Gitea's glob uses a bounded matcher, not a RegExp | about 40 lines more than needed |
| R5, R6 | Replaced in iteration 2: no distance limit | a harmless `Refs` |
| R7 | A returned change raises the shipment version without `shipment.changed` | one extra event |
| R8 | A commit that slips in during a push is not kept from being pushed; it cannot be merged | it is visible on the pull request |
| R9 | Wait detail of a pull request closed on the forge: `PR #7 needs a new Ship gate` | one text |
| R10 | The closing comment carries one marker per merged change it names | one extra comment |
| R11, R12 | `packages/repo-git`: only a missing folder counts as gone; a present folder with an unreadable status is `dirty` | a leftover folder and a warning |
| R13 | A head the approval does not cover answers `head-moved` | a less precise code for the UI |
| R14 | A squash without linked issues sends `No linked issue.` | one needless line |
| R15, R16 | Every git command reads the stored history: replacement refs, grafts and the commit-graph file are ignored | slower history reads in very large repositories |
| R17 | An `unrecorded` shipment publishes its stored approval by itself when only the export follows the approved head | the user would approve the same commit once more |

R1 and R4 (order of the GitHub recording) are closed: recorded on `ttdua/livespec-forge-sandbox` with the owner's consent.

---

## Known gaps

- Outside shipping, some revisions are still short branch names, which a tag of the same name takes over: `unit-workspace.ts:110`, `reviews-adapters.ts:114`, `worktree-lifecycle.ts:65` and `:79`, and `origin/<branch>` in `integration.ts:99` (a landing then stops as `unrecorded`; nothing wrong is merged). Tracked by #372.
- Minor, tracked: repeated error log of a main clone that cannot be updated (#364); stopping waits for the running synchronisation (#365); only the first 100 GitHub commit statuses are read (#366); unused members and copied constants (#367); a commit made between the clean-up's check and the removal (#238). Not tracked: a git list entry can be pruned before another folder is refused.
- An export can still take in a file written while it runs; that commit then does not count as the export and needs a new Ship gate.
- `ShippingService.merge` has no caller in the application until #55.
- A stop of the application before an approval is stored: the next start reads the head again and can take a later commit (accepted in D4).
- A commit that joins during the push itself can reach the remote branch; the application does not merge it (R8).
- Not tracked yet: the search for a lost pull request sees at most 50 hits and depends on the forge's search index, and it runs at every synchronisation while such a publish keeps failing; `listOpenIssues` stops after 10 pages, so a labelled issue beyond them gets no `Refs` line; `[Fixes][a\]b] #12` and an address with two levels of parentheses plus a `)` in the title keep their keyword.
- Not tracked yet, all after a 404 that does not mean "gone": Gitea answers 404 to pull requests, and still lists issues, when the pull request unit cannot be read (seen in its source), so such a pull request looks closed; a single 404 followed by a readable list does the same for a pull request or an issue; `findMergedPull` skips a candidate that answers `not-found`; `deleteBranch` of both adapters answers success on 404.
- Not tracked yet: a pull request whose head was moved on the forge ("Update branch") and merged, and which is gone or whose approval still covers the branch, is replaced by a second one with the same work; the user still confirms its merge.
- A development database that ran this branch before the rebase has to be deleted: the migration was renamed from `202701030000` to `202701050000`, because `main` now has `202701040001`.

---

## Rebase onto main

- Conflicts were in the composition root (the fix loop is wired there too), its tests, `git-cli.ts`, `fixture-reset.ts` and `30-platform.md`; both sides are kept.
- `main` removed Playwright. "Shipping problem appears live" is now a technical check in `tests/e2e/board-live.check.ts`; it needs no cache entry and fails when `shipment.changed` is removed from the board tokens. The commit that changed only the Playwright version is dropped.
- The delta of "GitPort commits and history" starts from the requirement as `main` has it now.
- The verifier of iteration 2 compared the conflict resolutions with both sides and found nothing lost.

---

## Validation on 10bbd6c4

- `task check`: exit 0 (unit: 10504 pass, 4 skip, 0 fail). The run before it ended with exit 201: two tests of `crates/pi-acp/tests/steering.rs` timed out on a busy machine (#314). They passed three times alone; this branch changes no Rust file.
- `task e2e:technical:replay`: exit 0 (171 pass). `task e2e:journeys:replay`: exit 0 (176 pass, 220 replayed). `task test:os`: exit 0 (16 pass, 1 skip).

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
| 10 (iteration 2) | sequential | `185a9bad..c259ddf3` | approved after 2 fix rounds | - |
| 10, minor findings | sequential | `065c7702..88f63685` | read by the parent only | - |
| 11 (iteration 3) | sequential | `5089737f..3dc97b82` | approved after 2 fix rounds | - |
| 11, minor findings | sequential | `a81663d3..10bbd6c4` | read by the parent only | - |

The whole-branch review of `1c86ac1a..e7edbc75` found 0 Critical and 3 Important; the final wave fixed all three.

---

## Next step

Run `/opsx-verify`.
