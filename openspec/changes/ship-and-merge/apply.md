# Apply Receipt

**Change**: `ship-and-merge`
**Iteration**: `5`
**Applied at**: `2026-12-25 12:14`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, reviewer `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.ship-and-merge`
- **Worktree branch**: `ship-and-merge`
- **Feature branch**: `change/ship-and-merge`
- **Base branch**: `main`

---

## Commits

- **Range**: `8dafefb8..3ff2449f` (the commit of this receipt follows)
- **Count**: `152`
- **Iteration 1**: `8dafefb8..eb97e6eb`; **iteration 2**: `bcb1dd9b..a119855b`; **iteration 3**: `e043bd5c..ce546310`; **iteration 4**: `b743a3c0..adab586b`; **iteration 5**: `371f2d2c..3ff2449f`
- **Rebase**: both branches were rebased onto `main` eight times, last on 2026-12-25 to `4e23d4d4`. Rulings, gaps, validation and lanes of earlier iterations, the review ranges below, and older `verify.md` reports, name the commits before.
- **Rewritten**: on 2026-12-25 the commit that recorded the GitHub exchanges again was rewritten with its 20 URL tokens redacted; the final tree did not change. The local `backup/*` branches still hold the unredacted file and MUST NOT be pushed.

---

## Tasks

- **Completed**: `60 of 60` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `PullRequest.fromFork?: true` (public, new) and the test hook `InMemoryForge.openForkPull`: a fork can open a pull request from a branch with a change's name, and the application would have adopted or closed it. Decided by the owner on 2026-12-24.
- `Shipment.approvalWaiting?: true` on the stage `merging` (public) and the column `shipment.approval_waiting` (schema, in the unreleased migration `202701070000_shipping_create_shipments`): an approval that waits for a running merge is no problem, and the board showed it as blocked. Decided by the owner on 2026-12-24.
- `PullRequest.head` and `headSha` of a merged pull request are those it was merged with (public, meaning stated): Gitea answers the live head of the branch. Decided by the owner on 2026-12-24.
- `GitStatus.hasSubmodules?: true` (public, new): removing a worktree deletes the repository of an initialised submodule with its unpushed commits. Decided by the owner on 2026-12-25.
- `ForgePort.getPullRequest` and `updatePullRequest`: `unavailable` for an unreadable merged head carries `details: { head, fromFork? }` (public, new), so that an unrelated pull request can be skipped. Decided by the owner on 2026-12-25.
- `GitPort.containsWork(dir, commit, head)` (public, new) and git 2.38 as the minimum (was 2.32): a forge can name a head that its merge does not hold. Decided by the owner on 2026-12-25.
- `RepoWorkspace.fetchMain(ref, { auth? })` (public, new): the check needs a fetch that also works on a dirty clone. Decided by the owner on 2026-12-25.
- `ShipRepo.holdsWork(id, mergeSha, head)` (public port of `@livespec/shipping`, new): follows from the two above.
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

## Fix iteration 4

Source: `verify.md` of iteration 3 (C1, W1, W2). The owner chose to fix all three, and decided the two contract additions and the GitHub recording after the first review.

| Item | Root cause | Fix |
|---|---|---|
| C1 | Gitea answers the live branch head for a merged pull request, so later commits looked merged and the clean-up deleted them | The merged head is read from `refs/pull/<n>/head`; the port promises it; the contract suite moves and deletes the branch after a merge, recorded on Gitea 1.27.3 and GitHub |
| W1 | Gitea names `refs/pull/<n>/head` as the branch once it is deleted | The branch name is read from `head.label` |
| W2 | A clean status hides ignored files in a submodule; the removal was forced | A worktree with an initialised submodule is kept; clean worktrees are removed without `--force` |
| Found in review | An unreadable merged head of another branch blocked a publish; one of the own branch blocked the abandon clean-up | Both are recognised by the error details |
| Rebase | The new change dialog did not follow shipping | `shipment.changed` and `pull-request.checks-changed` refresh change and session dialogs |

Spec changes: "ForgePort pull requests", "GitPort commits and history", "Gitea pull requests", "Worktree cleanup", "Publishing survives failures and stops", "Clean-up after an abandon"; new delta `units-and-evidence`; design D12b and D12c.

---

## Fix iteration 5

Source: `verify.md` of iteration 4 (V1, S11). The owner chose to fix V1.

| Item | Root cause | Fix |
|---|---|---|
| V1 | Gitea moves the ref of a merged head when a push arrives while it merges, so approved commits outside the merge looked merged and were deleted | The head of every merged pull request is checked with git before it is stored: the merge is repeated and the trees compared |
| Found in review | After a merge that git cannot repeat, the approval was published again; a clean rebase beside changed lines was not recognised; a failed check counted as an unknown head | The approval is used up; rebased commits are paired by authorship too; a failed check is a failed read |
| S11 | Three tests asserted less than their scenario | Assertions added |
| Rebase | `main` records version events in the docs transaction | `applyDeltaInUnit` records each event once; the service records version events only, as the living spec says |

Race on a real Gitea 1.27.3: 160 merges in all four styles during a push, none recorded without its commits, none published twice. The run was made before the last rebase, on the same shipping and git code.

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
| R18 | A unit whose worktree was kept for a submodule goes on from its old head when it is reopened (D12c) | a round lost to missing or conflicting code |
| R19 | A worktree folder deleted by hand is removed with its submodule repositories (D12c) | unpushed submodule commits of a folder the user deleted |
| R20 | A pull request that was never stored and is then merged in a way git cannot repeat gets a second one under the same approval (D12b) | the user sees a pull request with work that is already merged |

R1 and R4 (order of the GitHub recording) are closed: recorded on `ttdua/livespec-forge-sandbox` with the owner's consent.

---

## Known gaps

- Outside shipping, some revisions are still short branch names, which a tag of the same name takes over: `unit-workspace.ts:110`, `reviews-adapters.ts:114`, `worktree-lifecycle.ts:65` and `:79`, and `origin/<branch>` in `integration.ts:99` (a landing then stops as `unrecorded`; nothing wrong is merged). Tracked by #372.
- Minor, tracked: repeated error log of a main clone that cannot be updated (#364); stopping waits for the running synchronisation (#364); only the first 100 GitHub commit statuses are read (#335); unused members and copied constants (#364); a commit made between the clean-up's check and the removal (#238). Not tracked: a git list entry can be pruned before another folder is refused.
- An export can still take in a file written while it runs; that commit then does not count as the export and needs a new Ship gate.
- `ShippingService.merge` has no caller in the application until #55.
- A stop of the application before an approval is stored: the next start reads the head again and can take a later commit (accepted in D4).
- A commit that joins during the push itself can reach the remote branch; the application does not merge it (R8).
- Tracked by #397: the search for a lost pull request sees at most 50 hits and depends on the forge's search index, and it runs at every synchronisation while such a publish keeps failing; `listOpenIssues` stops after 10 pages, so a labelled issue beyond them gets no `Refs` line; `[Fixes][a\]b] #12` and an address with two levels of parentheses plus a `)` in the title keep their keyword.
- Tracked by #396, all after a 404 that does not mean "gone": Gitea answers 404 to pull requests, and still lists issues, when the pull request unit cannot be read (seen in its source), so such a pull request looks closed; a public GitHub repository was seen doing the same; a single 404 followed by a readable list does the same for a pull request or an issue; `findMergedPull` skips a candidate that answers `not-found`; `deleteBranch` of both adapters answers success on 404.
- Tracked by #397: a pull request whose head was moved on the forge ("Update branch") and merged, and which is gone or whose approval still covers the branch, is replaced by a second one with the same work; the user still confirms its merge.
- Tracked by #397: a `merging` shipment whose outcome cannot be read shows no problem on the board, because no stored problem is allowed in that stage; abandon and other merges stay refused until the forge can be read.
- Tracked by #397: after a merge the remote branch is deleted even when someone pushed to it after the merge, as "Clean-up after a merge" says; the local branch must be at the merged head.
- Tracked by #397: a unit worktree kept for its submodule is logged again at every clean-up (`packages/units/src/server/worktree-cleanup.ts:25`); a locked change worktree is refused only after its clean unit worktrees were removed (their branches stay).
- Tracked by #397: when the merge commit is not in the clone at first, or the forge names a head the clone does not know, approved commits after it need another Ship gate; the `head-moved` message speaks of "other commits" also after a merge that git cannot repeat; one read of a merged pull request can fetch several times; a merged pull request that is replaced under a new approval is forgotten without an event.
- Tracked by #397, from the last verification (W1, W2): a worktree removal that fails half-way leaves the folder and ends as done at the retry; a hook that rewrites commit messages makes a second Ship gate necessary whenever the export makes a commit.
- `origin/main` holds a GitHub recording with 21 URL tokens of the private sandbox repository. This branch replaces the file; the history of `main` keeps them. Whether they still work was not tested.
- A development database that ran this branch before the last rebase has to be deleted: the migration was renamed again, to `202701070000`, because `main` now has `202701060000`.

---

## Rebase onto main

- Conflicts were in the composition root (the fix loop is wired there too), its tests, `git-cli.ts`, `fixture-reset.ts` and `30-platform.md`; both sides are kept.
- `main` removed Playwright. "Shipping problem appears live" is now a technical check in `tests/e2e/board-live.check.ts`; it needs no cache entry and fails when `shipment.changed` is removed from the board tokens. The commit that changed only the Playwright version is dropped.
- The delta of "GitPort commits and history" starts from the requirement as `main` has it now.
- The verifier of iteration 2 compared the conflict resolutions with both sides and found nothing lost.
- The rebase of iteration 4 met the timeline dialogs: the event catalog (51 types now), `wire.ts` and `fixture-reset.ts` had conflicts. The last review of iteration 4 compared them with `main` and found nothing lost.
- The rebases of iteration 5: onto the docs references (`packages/durable-docs`), onto the forge items (event catalog, 52 types now; wiring; test support; both recorded fixtures, which were recorded again on Gitea 1.27.3 and, with the owner's consent, on `ttdua/livespec-forge-sandbox`; the shipping migration renamed to `202701070000`), and onto the reviewer worktrees (`main` deleted `checkout-copy/submodules.ts`, which this change had only touched). A reviewer read the first two and found nothing lost. Its findings are fixed: the related panel of the chat follows shipping events, the migration order test names the forge items, and two tests join shipping with the reference index and the forge items. The third rebase was read by the parent only.

---

## Validation on 3ff2449f

- `task check`: exit 0 (unit: 11948 pass, 4 skip, 0 fail).
- `task e2e:technical:replay`: exit 0 (228 pass). `task e2e:journeys:replay`: exit 0 (216 pass, 261 replayed). `task test:os`: exit 0 (35 pass, 2 skip).
- One `task check` before the last rebase ended with exit 201: two dialog tests of `crates/pi-acp/tests/extension_ui.rs` found two stdin logs, the flake of #314. They passed five times alone, and this branch changes no Rust file.
- The tests on real git take about 5 s each, so a plain `bun test` with its 5 s default can time out; `task test` allows 30 s.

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
| 12 (iteration 4) | sequential | `bd0581e6..4b3d77c6` | approved after 2 fix rounds | - |
| 13 (iteration 5) | sequential | `66809cdb..394be735` | approved after 1 fix round | - |
| 13, rebases | sequential | `31e9a996` (whole tree) and 4 fix commits up to `e3a846b6` | resolutions approved; the fix commits read by the parent only | - |

The whole-branch review of `1c86ac1a..e7edbc75` found 0 Critical and 3 Important; the final wave fixed all three.

---

## Next step

Run `/opsx-verify`.
