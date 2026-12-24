# Verification Report

**Change**: `ship-and-merge`
**Verified at**: `2026-12-24 20:55`
**Iteration**: `2`
**Verifier**: parent session (all suites, probes for W1 and W2, sample of the cited lines) with independent evidence from `superspec.verifier`

Outcome: **PASS_WITH_WARNINGS**. No critical issue; C1 of iteration 1 is fixed. One requirement is met only in part (W1).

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

44 of 44 ticked, none open.

---

## 3. Requirement Evidence

- [ ] ADDED / MODIFIED: implementation evidence (file / line): 44 of 45 pass, 1 in part (W1)
- [x] REMOVED: not applicable, the deltas remove nothing
- [x] RENAMED: not applicable, the deltas rename nothing

44 of 45 pass; 1 fails in part.

| Capability | Requirement | Op | Status | Evidence |
|---|---|---|---|---|
| change-lifecycle | Merge issues read | ADDED | Pass | `packages/changes/src/server/phases.ts:71`; `domain/phase-moves.ts:105` |
| change-lifecycle | Merge recorded | MODIFIED | Pass | `phases.ts:46,59`; `C/change-units.ts:75` |
| change-lifecycle | Abandon | MODIFIED | Pass | `server/commands.ts:146`; `C/change-units.ts:81` |
| change-lifecycle | Return to an earlier phase | MODIFIED | Pass | `phases.ts:152`; `S/server/in-unit.ts:64` |
| change-lifecycle | Change iterations cap | MODIFIED | Pass | `phases.ts:152,175` |
| composition-root | Shipping wiring | ADDED | Pass | `C/wire-shipping.ts:72,112,176,205`; `C/compose.ts:252,385`; `C/wire.ts:406` |
| domain-contracts | ForgePort pull requests | MODIFIED | Pass | `packages/contracts/src/ports/forge/port.ts:65,67,87,136` |
| domain-contracts | Domain event catalog | MODIFIED | Pass | `events/catalog.ts:122,173,238` |
| domain-contracts | GitPort commits and history | MODIFIED | Pass | `ports/git/port.ts:92`; `packages/repo-git/src/git-cli/git-cli.ts:270` |
| durable-docs | Closing a delta inside a caller's transaction | ADDED | Pass | `packages/durable-docs/src/services/in-unit.ts` |
| forge-gitea | Gitea required checks | ADDED | Pass | `packages/forge/src/gitea/branches.ts:14`; `context-glob.ts:124` |
| forge-gitea | Gitea branch deletion | ADDED | Pass | `gitea/branches.ts:35` |
| forge-gitea | Gitea check summary | MODIFIED | Pass | `gitea/checks.ts:24-42` |
| forge-gitea | Gitea pull requests | MODIFIED | Pass | `gitea/mapping.ts` (`toPullRequest`) |
| forge-github | GitHub required checks | ADDED | Pass | `github/branches.ts:47`; `rest/retry.ts:74`; `rest/required-checks.ts:21` |
| forge-github | GitHub branch deletion | ADDED | Pass | `github/branches.ts:72` |
| forge-github | GitHub check summary | MODIFIED | Pass | `github/checks.ts:23-47` |
| forge-github | GitHub pull requests | MODIFIED | Pass | `github/mapping.ts` (`toPullRequest`) |
| orchestrator | Limits of the issue label | MODIFIED | Pass | `packages/orchestrator/src/server/issue-label.ts:37,51` |
| **repo-workspace** | **Worktree cleanup** | MODIFIED | **Fail in part** | `packages/repo-git/src/workspace/worktree-lifecycle.ts:178` returns the error instead of `dirty` (W1) |
| repo-workspace | Git CLI adapter | MODIFIED | Pass | `git-cli/exec.ts` (`STORED_HISTORY_ENV`); `runner.ts` (`childEnv`) |
| ui-board | Board updates live | MODIFIED | Pass | `apps/web/src/lib/features/board/server/board-tokens.ts:13` |
| ship-and-merge | Shipping package | ADDED | Pass | `packages/shipping/package.json`; `S/index.ts` |
| ship-and-merge | Shipment record | ADDED | Pass | `S/store/migrations.ts:7`; `rows.ts:112`; `shipment-repository.ts:29` |
| ship-and-merge | Shipment events | ADDED | Pass | `S/server/write.ts:35,54`; `sync.ts:93` |
| ship-and-merge | Publishing on Ship gate approval | ADDED | Pass | `S/server/publish.ts:103`; `put-pull.ts:13` |
| ship-and-merge | Approval after the pull request was merged | ADDED | Pass | `S/server/approval.ts:83,145,190`; `publish.ts:145` |
| ship-and-merge | Only approved work is published | ADDED | Pass | `publish.ts:89,109,113,193`; `approved-heads.ts:35`; `C/ship-repo.ts:109` |
| ship-and-merge | Publishing survives failures and stops | ADDED | Pass | `publish.ts:128`; `find-pull.ts:13,41,62`; `effect-handlers.ts:157` |
| ship-and-merge | Pull request text | ADDED | Pass | `S/domain/pull-text.ts:23`; `closing-keywords.ts:100`; `server/text.ts:11` |
| ship-and-merge | Watching pull requests | ADDED | Pass | `sync.ts:84,111`; `read-pull.ts:65`; `watcher.ts:22` |
| ship-and-merge | Checks that decide the merge | ADDED | Pass | `S/domain/merge-checks.ts:12` |
| ship-and-merge | Merge command | ADDED | Pass | `S/server/merge.ts:146`; `merge-decision.ts:55,76,88,109` (order: S1) |
| ship-and-merge | One merge at a time | ADDED | Pass | `merge.ts:60,122` |
| ship-and-merge | Squash merge | ADDED | Pass | `S/server/squash.ts:22,29,66` |
| ship-and-merge | Landing a merged pull request | ADDED | Pass | `S/server/land.ts:42,68`; `C/ship-repo.ts:139` |
| ship-and-merge | Merge that cannot be recorded | ADDED | Pass | `land.ts:28,48,84` |
| ship-and-merge | Merge made on the forge | ADDED | Pass | `read-pull.ts:77-79`; `land.ts:30` |
| ship-and-merge | Closing issues after a merge | ADDED | Pass | `effect-handlers.ts:85,103` |
| ship-and-merge | Clean-up after a merge | ADDED | Pass | `effect-handlers.ts:124`; `C/ship-repo.ts:211` (see W1) |
| ship-and-merge | Clean-up after an abandon | ADDED | Pass | `effect-handlers.ts:141,157,168` |
| ship-and-merge | Issues a merge will close | ADDED | Pass | `S/server/issues.ts:63` |
| ship-and-merge | Shipping status reasons | ADDED | Pass | `S/domain/reasons.ts:41`; `server/signals.ts:9` |
| ship-and-merge | Durable docs check of the ship phase | ADDED | Pass | `C/shipping-adapters.ts:165`; `C/wire.ts:406` |
| ship-and-merge | Shipping observability | ADDED | Pass | `S/server/shipping-service.ts:32`; `sync.ts:17`; `domain/problems.ts` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test; some prove less than their scenario, listed below
- [x] The project test command was run fresh in this step

All runs on `eaf811eb`, in the worktree, one after another:

| Command | Exit | Result |
|---|---|---|
| `task check` (lint, unit, Rust, Go, web build) | 0 | unit: 10417 pass, 4 skip, 0 fail |
| `task e2e:technical:replay` | 0 | 171 pass, 167 replayed |
| `task e2e:journeys:replay` | 0 | 176 pass, 220 replayed |
| `task test:os` | 0 | 16 pass, 1 skip, 0 fail |

There are 218 scenarios. Every one has a test, although some tests have another title. "Proven" means that the test arranges the WHEN and asserts the whole THEN.

### ship-and-merge

| Test file | Proven scenarios |
|---|---|
| `tests/repo/shipping-entries`, `shipping-guard` | Entries resolve; Domain stays pure |
| `ST/testing/repository-contract.ts:34,104` | Restart keeps the shipment; Stale write is refused |
| `ST/server/read-pull.test.ts` | One query for a project; Check result is stored and published once; Failed read keeps the state |
| `ST/server/sync.test.ts` | Project without CI; Approval missed before a stop; Polling slows down when checks are settled; Stop during the merge; Synchronisation during a slow merge |
| `ST/server/publish.test.ts` | Approval opens the pull request; Second approval updates the same pull request; New gate in the same iteration publishes again; Pull request closed on the forge is replaced; Remaining commits get their own pull request; Second pull request fails once; Commit after an approval during the landing; Approval during the landing is not lost; Approval after the docs were repaired; Commit after a failed publish; Branch head unreadable at the approval; Branch head unreadable after a merge; Commit while the approval waits for a running merge; Export commit does not outdate the approval; Return during a failing publish; Dirty worktree blocks the publish; Pull request created before a stop is found again; Pull request merged before it was stored; Abandoned during the publish; Issue known by its label (body) |
| `ST/server/merge.test.ts` | All 11 of "Merge command" except the two in the weaker table; Another change is landing; Return while the forge is read; Merge is a squash; Answer lost after the forge merged; Forge refuses the merge; Repeated merge command; Issue known by its label (squash message) |
| `ST/server/land.test.ts` | Problem reaches the board; Abandon after a refused record; New commits are not recorded as merged; Dirty main clone after a refusal; Merge commit removed from the integration branch; Merged on the forge; Unpushed commits; Merged while a second publish fails; Merged while the change is in build (reasons in `signals.test.ts:81`) |
| `ST/server/in-unit.test.ts:160` | Abandon while the forge merges |
| `ST/server/effect-handlers.test.ts` | All 6 of "Closing issues after a merge"; all 5 of "Clean-up after an abandon"; Fork with the same branch name; Stop during an abandoned publish; Repeated clean-up |
| `W/ship-repo.e2e.test.ts:300,333,341` | Branch and worktrees removed; Unmerged work is kept; Unmerged unit branch is kept (real git; the warning and the remote delete are in `effect-handlers.test.ts:240,248`) |
| `ST/domain/pull-text.test.ts` | Standard description; Closing keyword is defused, in markup, in HTML; Change without a delta or issues |
| `ST/domain/merge-checks.test.ts` | All 4 of "Checks that decide the merge" |
| `ST/server/issues.test.ts` | Issues listed for the Ship gate; Forge unreachable |
| `ST/server/signals.test.ts`, `ST/domain/reasons.test.ts` | CI running; Approval waiting for a merge; Ready and failed checks; Pull request without checks; Returned change |
| `W/shipping.test.ts` | Main clone cannot be fast-forwarded; Stop between the merge and the record; Code under the export message; Next worktree starts from the merged code |
| `W/shipping-adapters.test.ts:307,321` | Invalid docs block the merge; Other phases are not checked |
| `ST/server/watcher.test.ts`, `observability.test.ts` | Stopped watcher reads nothing; Refused merge is traced; Token stays out of logs |

### Other capabilities

| Capability | Test files | Result |
|---|---|---|
| change-lifecycle (20) | `packages/changes/tests/server/phases.test.ts`, `commands.test.ts`; `W/change-units.test.ts` | Proven. "Merge and doc versions" needs `W/change-units.test.ts:217` for the docs half |
| composition-root (5) | `W/shipping.test.ts:51,89,149,351`; `W/compose.test.ts:1255` | Proven |
| domain-contracts (32) | `packages/contracts/tests/testing/forge.ts`, `testing/git.ts`, `events/catalog.test.ts`, `ports/forge/fake.test.ts` | Proven, except the type-level ones below |
| durable-docs (4) | `tests/services/in-unit.test.ts` | Proven |
| forge-github (16), forge-gitea (15) | `forge-branches`, `forge-pulls`, `forge`, `mapping` | Proven, some under other titles |
| orchestrator (4) | `issue-label.test.ts:106,126,138,158` | Proven |
| repo-workspace (13) | `acceptance.e2e`, `git-cli.contract`, `git-cli`, `git-cli.http`, `workspace/repo-workspace` | The 3 new ones are proven under other titles. I matched the 10 unchanged ones by title only |
| ui-board (4) | `tests/e2e/board-live.check.ts` | Two are weaker, below |

### Tests that prove less than their scenario

| Scenario | What is missing |
|---|---|
| Unapproved gate publishes nothing (`publish.test.ts:119`) | No open request is arranged. The filter on open gates is covered in `shipping-adapters.test.ts:217` |
| Living docs changed by another merge (`land.test.ts:112`) | The conflict is an arranged issue, not a merge of A. The answer of the return is not asserted |
| Pull request closed after a lost answer (`merge.test.ts:365`) | The answer of the return is not asserted |
| Only the user merges; Merge needs confirmation (`merge.test.ts:45,50`) | They assert the code only, which is the whole THEN. "No merge request sent" is asserted only in the order test |
| Problem shown (`signals.test.ts:33`) | `blocked` is asserted only for a removed connection (`W/shipping.test.ts`) |
| New waiting reason appears live (`board-live.check.ts:22`) | "Moves to the top of its group" is not asserted (older gap) |
| Shipping problem appears live (`:57`) | A fixture signal stands for the real main-clone failure. The path from event to row is proven |
| Handlers switch exhaustively; Payloads carry their subjects; Project removed event | Type level or one shared sample test, no named test |

### Errors in "Scenario → test"

| Row | Real place |
|---|---|
| Project without CI → `read-pull` | `sync.test.ts:46` |
| Ready and failed checks → `signals` | `ST/domain/reasons.test.ts:23` |
| Repeated clean-up → also `ship-repo.e2e` | Not there; `W/shipping-adapters.test.ts:613` |
| Fork with the same branch name → also `publish` | Only as the row "from a fork", `publish.test.ts:1008` |
| Merged state (Gitea) → `forge-pulls` | `gitea/forge-branches.test.ts:212` |
| Merged state, Test merge commit (GitHub) → `forge-pulls` | `github/forge.test.ts:227,236` |
| Pull request from a fork (both forges) → `forge-pulls` | `gitea/mapping.test.ts:162`, `github/mapping.test.ts:135` |
| No row at all | 13 unchanged scenarios: 3 of GitPort, 10 of repo-workspace |

---

## 5. Design and Contract Coherence (warning only)

- [ ] Decisions in design.md match the code: the texts of D10 and D13 are inexact (S9)
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

| Item | Result |
|---|---|
| D1, D2, D3, D5, D6, D7, D8, D11, D14, D15 | Match |
| D4 approval identity | Matches: one head read per approval, before the queue, and a failed read is kept |
| D9 clean-up | Matches; foreign or detached worktrees are kept too |
| D10 required checks | Behaviour matches the spec. The text says `unauthorized` means "not shown", but a repeated 401 fails the call (S9) |
| D12 lost create, queue | Matches now, including the abandon clean-up |
| D13 forge text | Matches, except that the text omits `No linked issue.` (S9) |
| Contracts table, every row | Matches, including the migration name `202701050000` and `approval_waiting` |
| Type block | Matches; `ForgeTarget`, `ChangeIssues` and `CloseAnswer` only name inline shapes |
| Deviations: `fromFork` and `openForkPull`; `approvalWaiting` and its column; `changedPaths` | All present as described |

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

**Commit range**: `f9b62b9c..eaf811eb` (85 commits). `apply.md` records `f9b62b9c..6dad1993`; the commit after it is that receipt.

---

## Issues

### CRITICAL

None.

### WARNING

**W1. A worktree whose status fails for another reason than `not-found` is not treated as `dirty`, and after a merge its remote branch stays.** `packages/repo-git/src/workspace/worktree-lifecycle.ts:178`, `git-cli.ts:185`.

- Reproduced by the parent on real git: a damaged index answers `failed`; the folder is kept. The clean-up effect then throws at `S/server/effect-handlers.ts:130`, before `deleteBranch`. No work is lost.
- Breaks "Worktree cleanup": a folder whose status cannot be read counts as one with uncommitted changes. `repo-workspace.test.ts:263` pins the opposite.
- Fix: decide which failures count as unreadable (a timeout should stay `failed`), change that test, and let the clean-up delete the remote branch before it reports a local failure.

**W2. A pull request that is gone from the forge traps its shipment.** `S/server/squash.ts:66`, `S/server/publish.ts:163`.

- Reproduced by the parent with the fakes. While `merging`, every synchronisation keeps `merging`, so abandon and the merges of other changes are refused. While `publishing`, each new Ship gate ends in the problem `not-found` and nothing is pushed.
- The spec allows the first case ("an unreadable one SHALL stay `merging`"). It needs a deleted pull request; which forges allow that was not checked.
- Fix: read `not-found` of a stored pull request as closed, and add a scenario.

### SUGGESTION

- **S1.** `S/server/merge-decision.ts:116`: a pull request already merged on the forge can be refused with `worktree-dirty` or `phase-incomplete` first; the watcher lands it anyway. State the order in the spec.
- **S2.** After `base-changed` or `merge-commit-missing`, only a new commit or an abandon helps. Say so in the problem message.
- **S3.** A retargeted pull request shows `CI running` while every merge answers `base-changed`. Show a problem.
- **S4.** After a return and a re-entry without a new gate, the board shows `Opening the pull request` although nothing is tried. Show that a Ship gate is needed.
- **S5.** In a ship phase without a required gate, a merge accepts the earlier approval after a return. Compare the current approval in `decideMerge`. The bundled pack requires the gate.
- **S6.** `unitsExitCheck` and `reviewsExitCheck` resolve at the call, so a merge recorded during shutdown would throw and finish at the next start (read, not reproduced). Keep the resolved services.
- **S7.** Add the shipping watcher to the disposal order test in `compose.test.ts`.
- **S8.** `C/loop-git.ts` (from `main`) passes a short branch name; add it to #372.
- **S9.** Correct D10 (a repeated 401 fails the call) and D13 (`No linked issue.`).
- **S10.** Correct the rows of "Scenario → test" listed in section 4.
- **S11.** Add the assertions listed in section 4.

---

## State of the issues of iteration 1

C1 and W1 to W6 are fixed. W7 is fixed in the documents; the code misses part of the requirement it added (W1 above).

The verifier also ran a randomised model of the service over the fakes. 7500 sequences pushed 12922 heads; three reports came from two of them. One is the gap that D4 accepts, a commit made before the first read of the head. The other shows the same pattern but could not be confirmed.

---

## Limitations

- No live GitHub or Gitea was used; the adapters run on recorded and hand-written exchanges.
- The fix loop and shipping running together were checked by reading only. The verifier found nothing lost in the conflict resolutions of the rebase.
- The parent checked W1, W2 and a sample of the cited lines; the other rows rest on the verifier's reading. The exit codes of some of its focused test runs were not captured; the suites above cover those files.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting W1 and W2
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**: run `/opsx-continue` with the worktree as working directory to create the finalize artifact, then `/opsx-archive`. W1 and W2 have no issue yet; fix them first or record them in one.
