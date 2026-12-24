# Verification Report

**Change**: `ship-and-merge`
**Verified at**: `2026-12-24 22:57`
**Iteration**: `3`
**Verifier**: parent session (all suites, probes for C1 and W2, source of Gitea 1.27.3) with independent evidence from `superspec.verifier`

Outcome: **FAIL**. On Gitea a change can be recorded merged without its last commits, and the clean-up then deletes them (C1).

`S` = `packages/shipping/src`, `ST` = `packages/shipping/tests`, `C` = `apps/web/src/lib/server/composition`, `W` = `tests/web/composition`.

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

48 of 48 ticked, none open.

---

## 3. Requirement Evidence

- [ ] ADDED / MODIFIED: implementation evidence (file / line): 41 of 45 pass, 4 fail in part (C1, W1, W2)
- [x] REMOVED: not applicable, the deltas remove nothing
- [x] RENAMED: not applicable, the deltas rename nothing

41 pass, 4 fail in part.

| Capability | Requirement | Op | Status | Evidence |
|---|---|---|---|---|
| change-lifecycle | Merge issues read | ADDED | Pass | `packages/changes/src/server/phases.ts:71`; `domain/phase-moves.ts:105` |
| change-lifecycle | Merge recorded | MODIFIED | Pass | `phases.ts:46,59`; `C/change-units.ts:75` |
| change-lifecycle | Abandon | MODIFIED | Pass | `server/commands.ts` (`abandonInUnit`); `C/change-units.ts:81` |
| change-lifecycle | Return to an earlier phase | MODIFIED | Pass | `phases.ts:152,175`; `S/server/in-unit.ts:64` |
| change-lifecycle | Change iterations cap | MODIFIED | Pass | `phases.ts:101,114,171` |
| composition-root | Shipping wiring | ADDED | Pass | `C/wire-shipping.ts:72,112,176,205`; `C/compose.ts:252,385`; `C/wire.ts:406`; `C/wire-requests.ts:135` |
| domain-contracts | ForgePort pull requests | MODIFIED | Pass as written | `ports/forge/port.ts:65,67,87,136`; does not say which head a merged one has (C1) |
| domain-contracts | Domain event catalog | MODIFIED | Pass | `events/catalog.ts:119,173,238` |
| domain-contracts | GitPort commits and history | MODIFIED | Pass | `ports/git/port.ts:92`; `git-cli.ts:270,295,309` |
| durable-docs | Closing a delta inside a caller's transaction | ADDED | Pass | `services/in-unit.ts:19,35`; `change-lifecycle.ts:35,45` |
| forge-gitea | Gitea required checks | ADDED | Pass | `gitea/branches.ts:14`; `context-glob.ts:124` |
| forge-gitea | Gitea branch deletion | ADDED | Pass | `gitea/branches.ts:35` |
| forge-gitea | Gitea check summary | MODIFIED | Pass | `gitea/checks.ts:24`; `mapping.ts:148` |
| forge-gitea | Gitea pull requests | MODIFIED | Pass as written | `gitea/mapping.ts:128`; see C1, W1 |
| forge-github | GitHub required checks | ADDED | Pass | `github/branches.ts:47`; `rest/required-checks.ts:11,21`; `rest/retry.ts:74` |
| forge-github | GitHub branch deletion | ADDED | Pass | `github/branches.ts:72` |
| forge-github | GitHub check summary | MODIFIED | Pass | `github/checks.ts:23` |
| forge-github | GitHub pull requests | MODIFIED | Pass | `github/mapping.ts:134`; `pulls.ts:46` |
| orchestrator | Limits of the issue label | MODIFIED | Pass | `server/issue-label.ts` (`reconcile`, `removeLabel`) |
| **repo-workspace** | **Worktree cleanup** | MODIFIED | **Fail in part** | `worktree-lifecycle.ts:176`, `git-cli.ts:183` are right; W2 |
| repo-workspace | Git CLI adapter | MODIFIED | Pass | `exec.ts:46,68`; `runner.ts:97` |
| ui-board | Board updates live | MODIFIED | Pass | `features/board/server/board-tokens.ts:13` |
| ship-and-merge | Shipping package | ADDED | Pass | `packages/shipping/package.json`; `S/index.ts` |
| ship-and-merge | Shipment record | ADDED | Pass | `store/migrations.ts:7`; `rows.ts:112`; `shipment-repository.ts:29` |
| ship-and-merge | Shipment events | ADDED | Pass | `server/write.ts:35,54`; `sync.ts:93` |
| ship-and-merge | Publishing on Ship gate approval | ADDED | Pass | `publish.ts:104`; `put-pull.ts:13` |
| **ship-and-merge** | **Approval after the pull request was merged** | ADDED | **Fail in part** | `approval.ts:83,145`, `publish.ts:146,164` are right on true heads; C1 |
| ship-and-merge | Only approved work is published | ADDED | Pass | `approved-heads.ts:35`; `publish.ts:90,110`; `C/ship-repo.ts:109` |
| **ship-and-merge** | **Publishing survives failures and stops** | ADDED | **Fail in part** | `publish.ts:129`; `find-pull.ts:13,42,68`; W1 |
| ship-and-merge | Pull request text | ADDED | Pass | `pull-text.ts:23`; `closing-keywords.ts:100`; `text.ts:11` |
| ship-and-merge | Watching pull requests | ADDED | Pass | `read-pull.ts:30,45,86`; `sync.ts:84`; `read-schedule.ts:28`; `watcher.ts:22` |
| ship-and-merge | Checks that decide the merge | ADDED | Pass | `merge-checks.ts:12` |
| ship-and-merge | Merge command | ADDED | Pass | `merge.ts:146`; `merge-decision.ts:55,76,88,109` |
| ship-and-merge | One merge at a time | ADDED | Pass | `merge.ts:60,122` |
| ship-and-merge | Squash merge | ADDED | Pass | `squash.ts:29,66` |
| ship-and-merge | Landing a merged pull request | ADDED | Pass | `land.ts:42,68`; `C/ship-repo.ts:139` |
| **ship-and-merge** | **Merge that cannot be recorded** | ADDED | **Fail in part** | `land.ts:28,48,84`; `head-moved` is missed on Gitea after a later push (C1) |
| ship-and-merge | Merge made on the forge | ADDED | Pass | `read-pull.ts:97`; `land.ts:30` |
| ship-and-merge | Closing issues after a merge | ADDED | Pass | `effect-handlers.ts:108,126`; `issue-links.ts:41` |
| ship-and-merge | Clean-up after a merge | ADDED | Pass | `effect-handlers.ts:151`; `C/ship-repo.ts:215,221`; given a wrong head by C1 |
| ship-and-merge | Clean-up after an abandon | ADDED | Pass | `effect-handlers.ts:169,186,198` |
| ship-and-merge | Issues a merge will close | ADDED | Pass | `issues.ts:32,62,79` |
| ship-and-merge | Shipping status reasons | ADDED | Pass | `reasons.ts:41`; `signals.ts:9` |
| ship-and-merge | Durable docs check of the ship phase | ADDED | Pass | `C/shipping-adapters.ts:165` |
| ship-and-merge | Shipping observability | ADDED | Pass | `shipping-service.ts:32`; `sync.ts:17`; `problems.ts` |

---

## 4. Scenario Coverage

- [ ] Every scenario maps to a test: "Handlers switch exhaustively" is checked by the type checker only, and two tests pass only on the fake forge (C1, W1)
- [x] The project test command was run fresh in this step

All runs on `3b8f129b`, in the worktree, one after another:

| Command | Exit | Result |
|---|---|---|
| `task check` (lint, unit, Rust, Go, web build) | 0 | unit: 10504 pass, 4 skip, 0 fail |
| `task e2e:technical:replay` | 0 | 171 pass, 167 replayed |
| `task e2e:journeys:replay` | 0 | 176 pass, 220 replayed |
| `task test:os` | 0 | 16 pass, 1 skip, 0 fail |

224 scenarios. I found a test for each, except the type-level one listed below. "Proven" means the test arranges the WHEN and asserts the whole THEN. Test titles equal the scenario names unless noted.

| Capability | Count | Test files | Result |
|---|---|---|---|
| ship-and-merge | 108 | files named in the plan | Proven, except the rows below |
| change-lifecycle | 20 | `phases.test.ts`, `commands.test.ts`, `W/change-units.test.ts` | Proven; docs half of "Merge and doc versions" is in `change-units.test.ts:219` |
| composition-root | 5 | `W/shipping.test.ts:51,89,149,351`, `W/compose.test.ts:1255` | Proven |
| domain-contracts | 34 | `testing/forge.ts`, `testing/git.ts`, `events/catalog.test.ts`, `ports/forge/fake.test.ts` | Covered, some in lower case or under other titles |
| durable-docs | 4 | `services/in-unit.test.ts:96,120,142,189` | Proven |
| forge-github | 16 | `forge-branches`, `forge-pulls`, `forge`, `mapping` | Covered, some under other titles |
| forge-gitea | 15 | same names under `gitea/` | Covered, some under other titles |
| orchestrator | 4 | `issue-label.test.ts:106,126,138,158` | Proven |
| repo-workspace | 14 | `acceptance.e2e`, `git-cli*`, `workspace/repo-workspace` | The 4 new ones are proven; 3 have other titles (`acceptance:136,155`, `git-cli.contract:121,128`) |
| ui-board | 4 | `tests/e2e/board-live.check.ts:22,36,46,57` | Two are weaker |

**New scenarios of iteration 3, all proven on the fakes:**

| Scenario | Test |
|---|---|
| Merged pull request deleted on the forge | `publish.test.ts:1312` |
| Pull request deleted on the forge | `sync.test.ts:187,218` |
| Repository no longer visible | `sync.test.ts:294` |
| Local removal fails | `effect-handlers.test.ts:308` |
| Access lost during the abandon | `effect-handlers.test.ts:461` |
| Damaged index needs force | `acceptance.e2e.test.ts:195` |

**Tests that prove less than their scenario:**

| Scenario | What is missing |
|---|---|
| Second pull request fails once (`publish.test.ts:167`) | Passes only because the fake freezes the merged head; false on Gitea (C1) |
| Pull request merged before it was stored (`:920`) | The same; false on Gitea once the branch is deleted (W1) |
| Unapproved gate publishes nothing (`:128`) | No open request is arranged |
| Living docs changed by another merge (`land.test.ts:112`) | The conflict is an arranged issue; the answer of the return is not asserted |
| Pull request closed after a lost answer (`merge.test.ts:380`) | The answer of the return is not asserted |
| Problem shown (`signals.test.ts:33`) | `blocked` is asserted only for a removed connection (`W/shipping.test.ts:301`) |
| New waiting reason appears live (`board-live.check.ts:22`) | "Moves to the top of its group" is not asserted |
| Shipping problem appears live (`:57`) | A fixture signal stands for the real failure |
| Handlers switch exhaustively | Type level only, no named test |
| Payloads carry their subjects; Project removed event | Only the shared sample test, `catalog.test.ts:437` |

---

## 5. Design and Contract Coherence (warning only)

- [ ] Decisions in design.md match the code: D8, D9 and D12 do not hold on Gitea (C1, W1); the text of D10 is inexact (S9)
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

| Item | Result |
|---|---|
| D1 to D7, D11, D13 to D15 | Match |
| D8, D9 | The code matches, but the Gitea adapter gives a wrong merged head (C1) |
| D10 | Behaviour matches the spec; its text on `unauthorized` is wrong (S9) |
| D12 | Matches on the fakes; the search fails on Gitea (C1, W1) |
| D12a | Matches: `read-pull.ts:30`, `publish.ts:164` |
| Contracts table and type block | Every row is present with that shape, including the migration name and `approval_waiting` |
| `fromFork`, `openForkPull` | Present, `port.ts:67` and the fake |
| `approvalWaiting` and its column | Present, `shipment.ts:31`, `migrations.ts:20` |
| `changedPaths` | Present, `ports/git/port.ts:92` |

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

**Commit range**: `0ac52879..3b8f129b` (107 commits). `apply.md` records `0ac52879..cdfa220c`; the two commits after it are that receipt.

---

## Issues

### CRITICAL

**C1. On Gitea a change is recorded merged without its last commits, and the clean-up deletes them.** `packages/forge/src/gitea/mapping.ts:136`; it reaches `S/server/find-pull.ts:84`, `S/server/publish.ts:152`, `S/server/land.ts:38` and `C/ship-repo.ts:202`.

- Cause: Gitea answers `head.sha` of a pull request with the current head of its branch, also after the merge (`services/convert/pull.go` of v1.27.3, read by the parent). The code takes it for the merged head. The fake forge keeps the merged head, so no suite can show this.
- Sequence: pull request 1 is merged at `c1`; the agent commits `c2`; a new Ship gate is approved; `c2` is pushed and creating the pull request fails once; the next synchronisation finds pull request 1 with head `c2` and records the change merged. The clean-up then removes the remote branch, the worktree and the local branch. A merge between the read and the push gives the same without any forge error.
- Reproduced by the verifier on a real Gitea 1.27.3 with real git, clean-up included, and by the parent with the fake forge answering like Gitea: `merged` with pull request 1, against `open` with pull request 2 when the head is kept.
- GitHub is not affected as far as seen: two merged pull requests of public repositories kept a head that differs from their branch now.
- Fix: read the head of a merged pull request from `GET /git/refs/pull/<n>/head`; say in the `ForgePort` contract that `headSha` of a merged pull request is the merged head; add a contract test that pushes to the branch after the merge, and record the Gitea exchange again.

### WARNING

**W1. On Gitea a merged pull request whose branch was deleted is not found, and a second one is opened.** `packages/forge/src/gitea/mapping.ts:134`, `S/server/find-pull.ts:84`.

- `head.ref` is then `refs/pull/<n>/head` instead of the branch. Breaks "Pull request merged before it was stored". Reproduced by the verifier on a real Gitea; the parent read the cause in the source.
- Fix: read the branch from `head.label`; cover it in the same contract test.

**W2. Unsaved work in a submodule with `ignore = all` is deleted by the clean-up.** `packages/repo-git/src/git-cli/git-cli.ts:470`, `workspace/worktree-lifecycle.ts:187`.

- `git status` hides the submodule, so the worktree counts as clean and is removed with force. The parent reproduced the wrong status on real git, the verifier also the removal.
- Fix: `--ignore-submodules=none` in `STATUS_ARGS`, with a test on real git.

### SUGGESTION

- **N1.** GitHub, too, can answer 404 for pull requests and still list issues; add it to that gap in `apply.md`.
- **N2.** Correct two rows of "Scenario → test": "Head without checks or statuses" and "Pull request comment and close".
- S1 to S8, S10 and S11 of iteration 2 are open, S9 is half done; see the next section.

---

## State of the findings of iteration 2

| Item | State | Evidence |
|---|---|---|
| W1 | Fixed | `worktree-lifecycle.ts:181`, `git-cli.ts:185`; remote deleted first, `effect-handlers.ts:157`; `acceptance.e2e.test.ts:195` |
| W2 | Fixed | `read-pull.ts:30`, `is-gone.ts:9`; `sync.test.ts:187,294` |
| S1 | Open | `merge-decision.ts:116`: an already merged pull request can still get `worktree-dirty` first |
| S2 | Open | `problems.ts:32`: two messages do not say what helps |
| S3 | Open | `reasons.ts:17`: a retargeted pull request shows its checks only |
| S4 | Open | `reasons.ts:25` shows `Opening the pull request` with no new gate |
| S5 | Open | `decideMerge` does not compare the current approval |
| S6 | Open | `wire-units.ts:159`, `wire-reviews.ts:151` resolve at the call |
| S7 | Open | `compose.test.ts:1226`: the order test has no shipping watcher |
| S8 | Open | #372 does not name `C/loop-git.ts` |
| S9 | Half fixed | D13 is corrected; D10 still says `unauthorized` means "not shown" |
| S10 | Mostly fixed | "Test merge commit is ignored" is in `github/forge.test.ts:236`; 13 unchanged scenarios have no row |
| S11 | Open | See the weaker tests in section 2 |

---

## Defect hunt of the verifier

**Randomised model** of one change over the fakes: 2500 sequences of 22 steps, in two modes. Each mode had 507 deleted pull requests (508 in Gitea mode) and 1343 lost accesses, plus lost answers, git failures, returns and abandons.

| Property | Frozen merged head | Gitea's live head |
|---|---|---|
| Unapproved head pushed or merged | 0 | 0 |
| Merge without the user or with checks not green | 0 | 0 |
| Recorded merged without all its work | 0 | **33** (C1) |
| Merged work published again | 24 | 24 |
| Stuck change, effect left over, open pull request after an abandon | 0 | 0 |

- All 24 follow the deletion of the merged pull request, the case D12a accepts. I read only the first trace.
- A first run reported 5 stuck changes. They were arranged failures still queued in my model; with more repair rounds there were none.
- The model has one change, so "an issue closed while another change needs it" rests on reading and tests. I found no defect there.
- The "gone" rule holds for repositories without issues: Gitea still lists open items (200) and answers 404 only to the issue-only list. On GitHub, `apache/kafka` and `apache/hadoop` still list them.

---

## Limitations

- GitHub was only read, on public pull requests; no write was made there in this step.
- After the W1 probe Gitea listed the second pull request as closed while the shipment said open; the verifier did not find out why.
- The parent checked C1, the cause of W1, the status half of W2 and the suites; the other rows rest on the verifier's reading.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [ ] PASS_WITH_WARNINGS
- [x] FAIL: fix the cause, then re-apply (iteration 4)

**Next step**: run `/opsx-apply` for iteration 4 of 5. C1 must be fixed; W1 has the same cause and belongs with it, W2 can lose work and is one argument. Then run `/opsx-verify` again.
