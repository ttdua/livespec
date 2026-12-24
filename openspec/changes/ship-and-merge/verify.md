# Verification Report

**Change**: `ship-and-merge`
**Verified at**: `2026-12-25 03:24`
**Iteration**: `4`
**Verifier**: parent session (all suites, own probe for V1 on a real Gitea, sample of the cited lines) with independent evidence from `superspec.verifier`

Outcome: **PASS_WITH_WARNINGS**. No critical issue; C1, W1 and W2 of iteration 3 are fixed. One warning can lose approved work in a narrow race on Gitea (V1).

`S` = `packages/shipping/src`, `ST` = `packages/shipping/tests/server`, `SD` = `packages/shipping/tests/domain`, `C` = `apps/web/src/lib/server/composition`, `W` = `tests/web/composition`, `F` = `packages/forge`, `RG` = `packages/repo-git`.

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

**Result**: `openspec validate ship-and-merge` exit 0:

```text
Change 'ship-and-merge' is valid
```

18 warnings, all "very long" requirement texts.

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked, or each open box has a recorded reason

56 of 56 ticked, none open.

---

## 3. Requirement Evidence

- [ ] ADDED / MODIFIED: implementation evidence (file / line): 46 of 47 pass, 1 fails in part (V1)
- [x] REMOVED: not applicable, the deltas remove nothing
- [x] RENAMED: not applicable, the deltas rename nothing

46 of 47 pass and 1 fails in part.

| Capability | Requirement | Op | Status | Evidence |
|---|---|---|---|---|
| change-lifecycle | Merge issues read | ADDED | Pass | `packages/changes/src/server/phases.ts:71`; `mergeBlockers` in `domain/phase-moves.ts` |
| change-lifecycle | Merge recorded | MODIFIED | Pass | `fromMerge` and `recordMerge` in `phases.ts`; `C/change-units.ts:75` |
| change-lifecycle | Abandon | MODIFIED | Pass | `abandonInUnit` in `server/commands.ts`; `C/change-units.ts:81` |
| change-lifecycle | Return to an earlier phase | MODIFIED | Pass | `phases.ts:160,175`; `S/server/in-unit.ts:64` |
| change-lifecycle | Change iterations cap | MODIFIED | Pass | `fromReturn` in `phases.ts`; the port is asked before the Stuck request is raised |
| composition-root | Shipping wiring | ADDED | Pass | `C/wire-shipping.ts:72,112,150,176,205,216,229,234`; `C/compose.ts:263,403`; `C/wire.ts:401,413,880` |
| **domain-contracts** | **ForgePort pull requests** | MODIFIED | **Fail in part** | `ports/forge/port.ts`; `F/src/gitea/pulls.ts:28`. The merged head can be wrong on Gitea (V1) |
| domain-contracts | Domain event catalog | MODIFIED | Pass | `events/catalog.ts:120,178,244` |
| domain-contracts | GitPort commits and history | MODIFIED | Pass | `ports/git/port.ts`; `RG/src/git-cli/git-cli.ts:220,281` |
| durable-docs | Closing a delta inside a caller's transaction | ADDED | Pass | `services/in-unit.ts:19,35`; `applyInTx` and `discardInTx` in `change-lifecycle.ts` |
| forge-gitea | Gitea required checks | ADDED | Pass | `F/src/gitea/branches.ts:14`; `context-glob.ts:124` (matcher body not read) |
| forge-gitea | Gitea branch deletion | ADDED | Pass | `gitea/branches.ts:35` |
| forge-gitea | Gitea check summary | MODIFIED | Pass | `gitea/checks.ts:24`; `mapping.ts:178` |
| forge-gitea | Gitea pull requests | MODIFIED | Pass as written | `gitea/pulls.ts:28,43`; `mapping.ts:142,153`. The ref it must read is what V1 moves |
| forge-github | GitHub required checks | ADDED | Pass | `F/src/github/branches.ts:47`; `rest/required-checks.ts`; `decide` in `rest/retry.ts` |
| forge-github | GitHub branch deletion | ADDED | Pass | `github/branches.ts:72` |
| forge-github | GitHub check summary | MODIFIED | Pass | `github/checks.ts` |
| forge-github | GitHub pull requests | MODIFIED | Pass | `github/mapping.ts`; `github/pulls.ts:24,55,79,93` |
| orchestrator | Limits of the issue label | MODIFIED | Pass | `server/issue-label.ts:37,55` (seen by search only; its tests pass) |
| repo-workspace | Worktree cleanup | MODIFIED | Pass | `RG/src/workspace/worktree-lifecycle.ts:176,191,207`; `git-cli.ts:170`; see V2 |
| repo-workspace | Git CLI adapter | MODIFIED | Pass | `exec.ts` (`STORED_HISTORY_ENV`); `childEnv` in `runner.ts` |
| ui-board | Board updates live | MODIFIED | Pass | `features/board/server/board-tokens.ts:13` |
| units-and-evidence | Worktree of a unit being fixed | MODIFIED | Pass | `packages/units/src/server/worktree-cleanup.ts:23`; `C/unit-workspace.ts:104` |
| units-and-evidence | Finish receipt and unit merge | MODIFIED | Pass | `evidence-commands.ts:167`, with the refusal caught and logged |
| ship-and-merge | Shipping package | ADDED | Pass | `packages/shipping/package.json`; `S/index.ts` |
| ship-and-merge | Shipment record | ADDED | Pass | `S/store/migrations.ts:7`; `rows.ts:112`; `shipment-repository.ts:29` |
| ship-and-merge | Shipment events | ADDED | Pass | `S/server/write.ts:35,54`; `sync.ts:93` |
| ship-and-merge | Publishing on Ship gate approval | ADDED | Pass | `publish.ts:104`; `put-pull.ts:13` |
| ship-and-merge | Approval after the pull request was merged | ADDED | Pass | `approval.ts:83,145`; `publish.ts:146,164`; relies on a true merged head |
| ship-and-merge | Only approved work is published | ADDED | Pass | `approved-heads.ts:35`; `publish.ts:90,110`; `C/ship-repo.ts:109` |
| ship-and-merge | Publishing survives failures and stops | ADDED | Pass | `publish.ts:129`; `find-pull.ts:33,88,99` |
| ship-and-merge | Pull request text | ADDED | Pass | `pull-text.ts:23`; `closing-keywords.ts:100`; `text.ts:11` |
| ship-and-merge | Watching pull requests | ADDED | Pass | `read-pull.ts:30,45,86`; `sync.ts:84`; `watcher.ts:22` |
| ship-and-merge | Checks that decide the merge | ADDED | Pass | `merge-checks.ts:12` |
| ship-and-merge | Merge command | ADDED | Pass | `merge.ts:146`; `merge-decision.ts:55,76,88,109`; see S1 |
| ship-and-merge | One merge at a time | ADDED | Pass | `merge.ts:60,122` |
| ship-and-merge | Squash merge | ADDED | Pass | `squash.ts:29,66` |
| ship-and-merge | Landing a merged pull request | ADDED | Pass | `land.ts:42,68`; `C/ship-repo.ts:139` |
| ship-and-merge | Merge that cannot be recorded | ADDED | Pass | `land.ts:28,48,84`; V1 hides a `head-moved` from it |
| ship-and-merge | Merge made on the forge | ADDED | Pass | `read-pull.ts:97`; `land.ts:30` |
| ship-and-merge | Closing issues after a merge | ADDED | Pass | `effect-handlers.ts:108,126`; `issue-links.ts:41` |
| ship-and-merge | Clean-up after a merge | ADDED | Pass | `effect-handlers.ts:151`; `C/ship-repo.ts:194,215,221`; gets a wrong head from V1 |
| ship-and-merge | Clean-up after an abandon | ADDED | Pass | `effect-handlers.ts:169,186,196,205` |
| ship-and-merge | Issues a merge will close | ADDED | Pass | `issues.ts:32,62,79` |
| ship-and-merge | Shipping status reasons | ADDED | Pass | `reasons.ts:41`; `signals.ts:9` |
| ship-and-merge | Durable docs check of the ship phase | ADDED | Pass | `C/shipping-adapters.ts:165` |
| ship-and-merge | Shipping observability | ADDED | Pass | `shipping-service.ts:32`; `sync.ts:17`; `problems.ts` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test; one is checked by the types only, and some tests prove less than their scenario (listed below)
- [x] The project test command was run fresh in this step

All runs on `43c4cd92`, in the worktree, one after another:

| Command | Exit | Result |
|---|---|---|
| `task check` (lint, unit, Rust, Go, web build) | 0 | unit: 11165 pass, 4 skip, 0 fail |
| `task test:os` | 0 | 16 pass, 1 skip, 0 fail |
| `task e2e:technical:replay`, first run | 201 | no test ran: the dev server did not answer within 60 s |
| `task e2e:technical:replay`, second run | 0 | 217 pass, 191 replayed |
| `task e2e:journeys:replay`, first run | 201 | 204 pass, 2 fail: both in `timeline-shaping.journey.ts`, waiting for the page to hydrate |
| `task e2e:journeys:replay`, second run | 0 | 206 pass, 241 replayed |

The first browser runs shared the machine with other work at a load average of 170 to 210; the runner reported a saturated CPU. Nothing was changed between the runs. The cause was not traced further than that.

All 240 scenarios have a test, and one of them is checked by the types only. Line numbers follow the order of the scenarios in the spec. Titles equal the scenario name unless noted.

**"Body" says how far I checked.** *Read*: I read the assertions, and they prove the whole THEN unless listed under "Tests that prove less". *Title*: I matched title and file and the test passed, but I did not read all its assertions.

### ship-and-merge (109)

| Requirement | Tests | Body |
|---|---|---|
| Shipping package | `tests/repo/shipping-entries:5`, `shipping-guard:69` | Title |
| Shipment record | `tests/testing/repository-contract:34`, `ST/read-pull:113`, `repository-contract:104` | Title |
| Shipment events | `ST/land:39`, `ST/sync:50` | Read, title |
| Publishing on approval | `ST/publish:46,105,125,139,145` | Read, except `:46` |
| Approval after the merge | `ST/publish:157,178,252,299,1340,196`; `W/shipping-gitea:54` | Read |
| Only approved work | `ST/publish:515,582,605,727,563`; `W/shipping-adapters:538,547`, `W/shipping:237`, `W/ship-repo.e2e:172,185`; `ST/publish:573` | Adapter and e2e tests read, others title |
| Survives failures and stops | `ST/sync:31`; `ST/publish:895,907,931,952`; `ST/effect-handlers:755`; `ST/publish:1134`; `ST/effect-handlers:716`; `W/shipping-gitea:87` | Read, except `sync:31`, `publish:895`, `publish:1134` |
| Pull request text | `SD/pull-text:16,25,67,117`; `ST/publish:67`, `ST/merge:334`; `SD/pull-text:36` | Title |
| Watching | `ST/read-pull:21`; `ST/sync:37`; `ST/read-pull:37`; `ST/sync:187,294`; `ST/watcher:109` | `sync:187,294` read, others title |
| Checks that decide | `SD/merge-checks:18,22,28,33` | Title |
| Merge command | `ST/merge:29,38,45,50,54,68,74,97,103` | Title |
| One merge at a time | `ST/merge:226,280`; `ST/in-unit:149` | Title |
| Squash merge | `ST/merge:312,371`; `ST/sync:151,318`; `ST/merge:380,403,422` | Read, except `merge:312` |
| Landing | `W/shipping:164`, `W/ship-repo.e2e:265`; `ST/land:24`, `W/shipping:179`; `ST/in-unit:160`; `ST/land:61`, `W/shipping:206` | `ST/land` and e2e read, others title |
| Merge that cannot be recorded | `ST/land:112,125,146,173,194` | Read |
| Merge made on the forge | `ST/land:214,221,242,256`; `ST/signals:81` | Read |
| Closing issues | `ST/effect-handlers:51,70,79,108,125,135`; `W/shipping:278` | Title |
| Clean-up after a merge | `ST/effect-handlers:285,293,308,293,301`; `W/ship-repo.e2e:300,333,341` | Read |
| Clean-up after an abandon | `ST/effect-handlers:370,390,473,502,532,665` | Read |
| Issues a merge will close | `ST/issues:15,58` | Title |
| Status reasons | `SD/reasons:19`; `ST/signals:47`; `SD/reasons:23`; `ST/signals:26,33,75` | `ST/signals` read, `SD/reasons` title |
| Durable docs check | `W/shipping-adapters:307,321` | Title |
| Observability | `ST/observability:11,37`; `W/ship-repo.e2e:218` | e2e read, others title |

### Other capabilities (131)

| Capability | Tests | Body |
|---|---|---|
| change-lifecycle (20) | `phases.test`: Merge issues `631,652,660`; Merge recorded `505,599,568,543`; Return `252,275,286`; Cap `321,417,461,349,379,405`. `commands.test:229,236,259`. `W/change-units:177` | Title |
| composition-root (5) | `W/shipping:51,89,149`, `W/compose:1329`, `W/shipping:351` | `:351` read, others title |
| domain-contracts, forge (10) | `testing/forge.ts:175,188,196,208,224,241,249,295`; `fake.test:265,100` | `208` to `249` read, others title |
| domain-contracts, events (18) | `catalog.test:178,235,262,292,331,371,377,389,422,449,467,478,495`. Other titles: `411` (decider tier), `459` (reviews), `444` (payloads, project removed), `527` (exhaustive switch) | Title |
| domain-contracts, git (9) | `testing/git.ts:223,239,246,282,292,311,340,256,458` | `256` read, others title |
| durable-docs (4) | `services/in-unit.test:96,120,142,189` | Title |
| forge-gitea (17) | `forge-branches:39,55,63,71,80,156,166,209`; `forge-pulls:81,98`; `mapping:162`. Other titles in `forge-pulls`: `181,210` (checks), `25` (marker, duplicate), `51` (update) | `forge-pulls:81,98` read, others title |
| forge-github (16) | `forge-branches:55,70,79,96,109,183,216,234,241`; `forge.test:227,236`; `mapping:135`. Other titles: `forge-pulls:169,82,44,113`, `forge-writes:85` | `:85` and `:113` read, others title |
| orchestrator (4) | `issue-label.test:106,126,138,158` | Title |
| repo-workspace (17) | `workspace/repo-workspace.test:229,237,246,255,329`; `acceptance.e2e:195,320,249,290`; `git-cli.test:22,364`; `git-cli.http:67`; `git-cli.contract:12`. Other titles: `acceptance.e2e:155` (unreadable), `135` (folder deleted), `git-cli.contract:121,128` (replacement refs) | `acceptance.e2e` and `git-cli.contract` read, others title |
| ui-board (4) | `tests/e2e/board-live.check:22,36,46,57` | Read; not run by me |
| units-and-evidence (7) | `evidence-commands.test:280,291,838,260,238,323,335`; `W/units-adapters:449` | `238,260,449` read, others title |

### Tests that prove less than their scenario

| Scenario | What is missing |
|---|---|
| Unapproved gate publishes nothing (`publish:139`) | No open request is arranged |
| Living docs changed by another merge (`land:112`) | The answer of the return is not asserted. `unrecorded` afterwards would also hold after a refusal |
| Pull request closed after a lost answer (`merge:380`) | The same: `open` would also hold after a refusal |
| Problem shown (`signals:33`) | Status `blocked` is not asserted there; `W/shipping.test.ts` asserts it for a removed connection |
| New waiting reason appears live (`board-live:22`) | "Moves to the top of its group" is not asserted |
| Shipping problem appears live (`board-live:57`) | A fixture signal stands for the failed fast-forward |
| Branch moved after the merge (`testing/forge.ts:224`) | Pushes only after the merge ended, so it cannot show V1 |
| Handlers switch exhaustively | Type level only |
| Payloads carry their subjects; Project removed event | One shared sample test only (`catalog:444`) |

**"Scenario → test" list:**
- Two rows name the wrong file. "Head without checks or statuses" is in `forge-pulls.test.ts:169`, and "Test merge commit is ignored" is in `forge.test.ts:236`.
- "Pull request comment and close" also needs `forge-writes.test.ts:85`.
- 20 unchanged scenarios have no row.

---

## 5. Design and Contract Coherence (warning only)

- [ ] Decisions in design.md match the code: D9 and D12b do not hold in the race of V1; the text of D10 is inexact (S9)
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

| Item | Result |
|---|---|
| D1 to D8, D11, D12, D12a, D13 to D15 | Match |
| D9 | The code matches, but V1 breaks its promise that no work is lost |
| D10 | Behaviour matches. The text still says `unauthorized` means "not shown" (`design.md:59`), while a 401 fails the call |
| D12b | The adapter reads the ref, but that ref is not always the merged head (V1) |
| D12c | Matches, also on real git with an initialised submodule in a unit |
| Contracts table and type block | Every row I compared has the planned shape, including the migration name and `approval_waiting` |
| Contract deviations (6) | All present: `fromFork` and `openForkPull`; `approvalWaiting`; the meaning of the merged head; `hasSubmodules`; error `details`; `changedPaths` |

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

**Commit range**: `ea043539..43c4cd92` (129 commits). `apply.md` records `ea043539..8a8dade3`; the two commits after it change only `apply.md` and `tasks.md`.

---

## Issues

### CRITICAL

None.

### WARNING

**V1. On Gitea, a merge made on the forge while the application pushes newly approved commits is recorded as if it contained them.** `packages/forge/src/gitea/pulls.ts:28`; it reaches `S/server/land.ts:38`, `S/server/find-pull.ts:118` and `C/ship-repo.ts:202`.

- Sequence: pull request 1 is open at `c1`; the agent commits `c2` and a new Ship gate is approved; while `c2` is pushed, someone merges pull request 1 on Gitea. The merge holds `c1` only, but Gitea moves `refs/pull/1/head` to `c2`. The next synchronisation records the change merged, and the clean-up deletes the remote branch, the worktree and the local branch.
- Reproduced on Gitea 1.27.3. Verifier, through the real adapter and service: 25 of 50 merges started in the first 350 ms of the push. Parent, with plain git and the API: 21 of 40 merges were accepted during a push, and in 9 of them the ref named `c2` while `c2` was not in `main`.
- Why no critical: it needs a merge on the forge within a fraction of a second of the push of a second approval; the application's own merge command waits for the push. The commits stay readable through `refs/pull/<n>/head`. The machine was heavily loaded, so the window is probably shorter in normal use.
- Fix: do not trust the ref alone. Before recording, check that the merge commit contains the head, for example that `git merge-tree --write-tree <merge commit> <head>` gives the tree of the merge commit, and answer `head-moved` otherwise. The verifier tried this with squash, merge, rebase and rebase-merge. It needs git 2.38 (the package allows 2.32) and probably a `GitPort` operation, so the owner has to decide. Add a test in which the ref moves during the merge.

### SUGGESTION

- **V2.** `RG/src/workspace/worktree-lifecycle.ts:191`: a removal that fails half-way, for example on a folder owned by root, ends as `removed` at the retry and leaves the folder. Log a warning when the folder exists without a registered worktree. No commit is lost.
- **V3.** Work that `git status` does not show (`--skip-worktree`, a repository of its own in an ignored folder) is removed with the worktree. Name it as a limit in D12c.
- **S1.** `S/server/merge-decision.ts:116`: a pull request already merged on the forge can first be refused with `worktree-dirty`; the watcher lands it anyway. State the order in the spec.
- **S2.** `S/domain/problems.ts`: say in `base-changed` and `merge-commit-missing` what helps.
- **S3, S4, S5.** Show a retargeted pull request as a problem; show that a Ship gate is needed after a return; compare the current approval in `decideMerge`.
- **S6.** Keep the resolved services in `wire-units.ts` and `wire-reviews.ts`.
- **S7.** Add shipping to the order test in `compose.test.ts`.
- **S8.** Name `C/loop-git.ts` in #372.
- **S9.** Correct D10: a 401 fails the call.
- **S10, N2.** Correct the rows of "Scenario → test" listed in section 4.
- **S11.** Add the missing assertions listed in section 4.
- **N1.** Name the GitHub case of #396 in `apply.md` too.

---

## State of the findings of iteration 3

| Item | State | Evidence |
|---|---|---|
| C1 | Fixed; a narrow variant is left (V1) | Real Gitea: create failed once after a merge → pull request 2 with `c2`, then merged by the user; `b.ts` is in `main` and the clean-up ended |
| W1 | Fixed | Real Gitea: lost create, merge with branch deletion, restart → landed with pull request 1, no second one |
| W2 | Fixed | `worktree-lifecycle.ts:176`; `acceptance.e2e:320,249`; repeated on real git for a unit |
| N1 | Half done | #396 names the GitHub case; `apply.md` names Gitea only |
| N2 | Open | Section 2 |
| S1 to S5, S7, S8, S11 | Open | Section 4 |
| S6 | Open, harmless | `wire-units.ts:159` and `wire-reviews.ts` still resolve at each call |
| S9 | Half done | D13 is right, D10 is not |
| S10 | Open, minor | 20 unchanged scenarios without a row |

---

## Defect hunt of the verifier

**On real Gitea:**
- Merged on the forge as squash, merge, rebase, rebase-merge and fast-forward: all landed and were cleaned up.
- A required check that is missing, pending or failing blocked the merge; a green one allowed it.
- An unapproved commit gave `head-moved`.
- After a lost merge answer with a later commit, nothing was recorded, and the later commit got its own pull request.
- A branch deleted while its pull request was open, and an abandon after a lost create, ended correctly.
- A commit made after the merge kept the worktree and the local branch.
- Right after a push and a merge, the ref was correct in 20 of 20 cases.

**Randomised model** of two changes over the fakes, with deleted pull requests, a lost and regained access, unreadable merged heads, lost answers and git failures. The last version ran 3000 sequences of 24 steps:

| Property | Violations |
|---|---|
| Unapproved head pushed or merged | 0 |
| Merge without the user, or with a red or pending required check | 0 |
| Recorded merged without all its work | 0 |
| Stuck change, effect left over, open pull request after an abandon | 0 |
| Same head merged twice | 26, all after a merged pull request was deleted (accepted in D12a) |

- Earlier versions reported a few leftovers. They came from my arranged failures and from a fake that allowed two open pull requests of one branch, and they were gone once I corrected the model.
- The model's forge always gives the true merged head, so it cannot show V1. It does not cover issues either.

**By reading only, no defect found:** closing an issue that another open change needs, the fix loop, `timeline-stamps.ts` and the wiring in `wire.ts`.

---

## Limitations

- For scenarios marked "Title" the verifier matched the test by title and saw it pass, but did not read all its assertions.
- GitHub was judged by its recorded exchanges and the code; whether it has a race like V1 was not tested.
- The parent checked V1, a sample of the cited lines and the suites; the other rows rest on the verifier's reading.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting V1
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**: decide on V1, which no issue tracks yet: fix it in iteration 5 of 5, or record it in #397. Then run `/opsx-continue` with the worktree as working directory to create the finalize artifact, and `/opsx-archive` after it.
