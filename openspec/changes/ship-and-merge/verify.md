# Verification Report

**Change**: `ship-and-merge`
**Verified at**: `2026-12-25 13:03`
**Iteration**: `5`
**Verifier**: parent session (all suites, the git half of W1 and W2, sample of the cited lines) with independent evidence from `superspec.verifier`

Outcome: **PASS_WITH_WARNINGS**. No critical issue; V1 of iteration 4 is fixed. Neither warning loses a commit or lets unapproved work through.

`S` = `packages/shipping/src`, `ST` = `packages/shipping/tests/server`, `SD` = `packages/shipping/tests/domain`, `C` = `apps/web/src/lib/server/composition`, `W` = `tests/web/composition`, `F` = `packages/forge`, `RG` = `packages/repo-git`, `CT` = `packages/contracts`.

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

60 of 60 ticked, none open.

---

## 3. Requirement Evidence

- [ ] ADDED / MODIFIED: implementation evidence (file / line): 48 of 49 pass, 1 fails in part (W1)
- [x] REMOVED: not applicable, the deltas remove nothing
- [x] RENAMED: not applicable, the deltas rename nothing

48 of 49 pass and 1 fails in part (W1).

| Capability | Requirement | Op | Status | Evidence |
|---|---|---|---|---|
| change-lifecycle | Merge issues read | ADDED | Pass | `packages/changes/src/server/phases.ts:71`; `domain/phase-moves.ts:105` |
| change-lifecycle | Merge recorded | MODIFIED | Pass | `phases.ts:46,59`; `C/change-units.ts:75` |
| change-lifecycle | Abandon | MODIFIED | Pass | `server/commands.ts:146`; `C/change-units.ts:81` |
| change-lifecycle | Return to an earlier phase | MODIFIED | Pass | `phases.ts:160,175`; `S/server/in-unit.ts:64` |
| change-lifecycle | Change iterations cap | MODIFIED | Pass | `phases.ts:152` |
| composition-root | Shipping wiring | ADDED | Pass | `C/wire-shipping.ts:72,112,176,205,216,229,234`; `C/compose.ts:266,407`; `C/wire.ts:416,868` |
| domain-contracts | ForgePort pull requests | MODIFIED | Pass | `CT/src/ports/forge/port.ts:73,75,95,157`; the race is handled in `S/server/merged-head.ts:117` |
| domain-contracts | Domain event catalog | MODIFIED | Pass | `CT/src/events/catalog.ts:123,183,250` |
| domain-contracts | GitPort commits and history | MODIFIED | Pass | `RG/src/git-cli/git-cli.ts:225,281,306`; `merged-work.ts:113,139` |
| durable-docs | Closing a delta inside a caller's transaction | ADDED | Pass | `packages/durable-docs/src/services/in-unit.ts:19,35`; `change-lifecycle.ts:38,45` |
| forge-gitea | Gitea required checks | ADDED | Pass | `F/src/gitea/branches.ts:14`; `context-glob.ts:124` |
| forge-gitea | Gitea branch deletion | ADDED | Pass | `gitea/branches.ts:35` |
| forge-gitea | Gitea check summary | MODIFIED | Pass | `gitea/checks.ts:24`; `mapping.ts:178` |
| forge-gitea | Gitea pull requests | MODIFIED | Pass | `gitea/pulls.ts:28,43`; `mapping.ts:142,153` |
| forge-github | GitHub required checks | ADDED | Pass | `F/src/github/branches.ts:47`; `rest/required-checks.ts:11,21`; `rest/retry.ts:74` |
| forge-github | GitHub branch deletion | ADDED | Pass | `github/branches.ts:72` |
| forge-github | GitHub check summary | MODIFIED | Pass | `github/checks.ts:23` |
| forge-github | GitHub pull requests | MODIFIED | Pass | `github/mapping.ts:134`; `github/pulls.ts:24,55,79,93` |
| orchestrator | Limits of the issue label | MODIFIED | Pass | `packages/orchestrator/src/server/issue-label.ts:46-55` |
| repo-workspace | Main clone fetch | ADDED | Pass | `RG/src/workspace/integration.ts:48,95` |
| repo-workspace | Worktree cleanup | MODIFIED | Pass as written | `worktree-lifecycle.ts:110,176,207`; `git-cli.ts:175`; see W1 |
| repo-workspace | Git CLI adapter | MODIFIED | Pass | `git-cli/exec.ts:50,72`; `runner.ts` (`childEnv`) |
| ship-and-merge | Shipping package | ADDED | Pass | `packages/shipping/package.json`; `S/index.ts` |
| ship-and-merge | Shipment record | ADDED | Pass | `S/store/migrations.ts:7`; `rows.ts:112`; `shipment-repository.ts:29` |
| ship-and-merge | Shipment events | ADDED | Pass | `S/server/write.ts:35,53`; `sync.ts:92` |
| ship-and-merge | Publishing on Ship gate approval | ADDED | Pass | `publish.ts:109`; `put-pull.ts:13` |
| ship-and-merge | Approval after the pull request was merged | ADDED | Pass | `approval.ts:87,149`; `publish.ts:156,177` |
| ship-and-merge | Only approved work is published | ADDED | Pass as written | `approved-heads.ts:35`; `publish.ts:98`; `C/ship-repo.ts:112`; see W2 |
| ship-and-merge | Publishing survives failures and stops | ADDED | Pass | `publish.ts:138`; `find-pull.ts:35,102` |
| ship-and-merge | Pull request text | ADDED | Pass | `S/domain/pull-text.ts:23`; `closing-keywords.ts:100` |
| ship-and-merge | Watching pull requests | ADDED | Pass | `merged-head.ts:74,91,117,147`; `unseen-merge.ts:13`; `read-pull.ts:24,41,81` |
| ship-and-merge | Checks that decide the merge | ADDED | Pass | `S/domain/merge-checks.ts:12` |
| ship-and-merge | Merge command | ADDED | Pass | `merge.ts:147`; `merge-decision.ts:69,102,123`; see S5 |
| ship-and-merge | One merge at a time | ADDED | Pass | `merge.ts:61,123` |
| ship-and-merge | Squash merge | ADDED | Pass | `squash.ts:31,69` |
| ship-and-merge | Landing a merged pull request | ADDED | Pass | `land.ts:42,68`; `C/ship-repo.ts:158` |
| ship-and-merge | Merge that cannot be recorded | ADDED | Pass | `land.ts:28,48,88` |
| ship-and-merge | Merge made on the forge | ADDED | Pass | `read-pull.ts:81`; `land.ts:30` |
| ship-and-merge | Closing issues after a merge | ADDED | Pass | `effect-handlers.ts:108,126`; `S/domain/issue-links.ts:41` |
| **ship-and-merge** | **Clean-up after a merge** | ADDED | **Fail in part** | `effect-handlers.ts:151`; `C/ship-repo.ts:213,240`; W1 |
| ship-and-merge | Clean-up after an abandon | ADDED | Pass | `effect-handlers.ts:169,186,196,205` |
| ship-and-merge | Issues a merge will close | ADDED | Pass | `issues.ts:32,62,79` |
| ship-and-merge | Shipping status reasons | ADDED | Pass | `S/domain/reasons.ts:41`; `signals.ts:9` |
| ship-and-merge | Durable docs check of the ship phase | ADDED | Pass | `C/shipping-adapters.ts:165` |
| ship-and-merge | Shipping observability | ADDED | Pass | `shipping-service.ts:32`; `sync.ts:17` |
| ui-board | Board updates live | MODIFIED | Pass | `features/board/server/board-tokens.ts:13` |
| ui-connections-projects | Environment check | MODIFIED | Pass | `features/environment/server/environment.ts:2,34` |
| units-and-evidence | Worktree of a unit being fixed | MODIFIED | Pass | `packages/units/src/server/worktree-cleanup.ts:14`; `C/unit-workspace.ts:104` |
| units-and-evidence | Finish receipt and unit merge | MODIFIED | Pass | `evidence-commands.ts:167-182` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test; one is checked by the types only, and some tests prove less than their scenario (listed below)
- [x] The project test command was run fresh in this step

All runs on `e7f46a0d`, in the worktree, one after another; each passed the first time:

| Command | Exit | Result |
|---|---|---|
| `task check` (lint, unit, Rust, Go, web build) | 0 | unit: 11948 pass, 4 skip, 0 fail |
| `task e2e:technical:replay` | 0 | 228 pass, 202 replayed |
| `task e2e:journeys:replay` | 0 | 216 pass, 261 replayed |
| `task test:os` | 0 | 35 pass, 2 skip, 0 fail |

All 249 scenarios have a test. One is checked by the types only, and some tests prove less than their scenario (listed below). Line numbers follow the scenario order of the spec, and the title is the scenario name unless noted.

### ship-and-merge

| Requirement | Tests |
|---|---|
| Shipping package | `tests/repo/shipping-entries:5`, `shipping-guard:69` |
| Shipment record | `packages/shipping/tests/testing/repository-contract:34`, `ST/read-pull:113`, `repository-contract:104` |
| Shipment events | `ST/land:39`, `ST/sync:50` |
| Publishing on approval | `ST/publish:46,105,125,139,146` |
| Approval after the merge | `ST/publish:158,179,253,300,1341,197`; `W/shipping-gitea:65` |
| Only approved work | `ST/publish:516,583,606,728,564`; `W/ship-repo.e2e:76,89`, `W/shipping:250`; `ST/publish:574` |
| Survives failures and stops | `ST/sync:31`; `ST/publish:896,908,932,953`; `ST/effect-handlers:755`; `ST/publish:1135`; `ST/effect-handlers:716` |
| Pull request text | `SD/pull-text:16,25,67,117`; `ST/publish:67`, `ST/merge:365`; `SD/pull-text:36` |
| Watching | `ST/read-pull:21`; `ST/sync:37`; `ST/read-pull:37`; `ST/merged-head:80` with `W/shipping-gitea:98` and `W/shipping-real-git.e2e:101`; `ST/merged-head:439`; `ST/sync:362,187,294`; `ST/watcher:109` |
| Checks that decide | `SD/merge-checks:18,22,28,33` |
| Merge command | `ST/merge:29,38,45,50,54,68,74,97,103` |
| One merge at a time | `ST/merge:257,311` |
| Squash merge | `ST/merge:343,402`; `ST/sync:151,318`; `ST/merge:411,434,453` |
| Landing | `W/ship-repo.e2e:169`; `ST/land:24` with `W/shipping:192`; `ST/in-unit:160`; `W/shipping:219` with `ST/land:61` |
| Merge that cannot be recorded | `ST/land:112,125,146,173,194` |
| Merge made on the forge | `ST/land:214,221,242,256` |
| Closing issues | `ST/effect-handlers:51,70,79,108,125,135` |
| Clean-up after a merge | `ST/effect-handlers:285,293,308,293,301`; `W/ship-repo.e2e:257,290,298` |
| Clean-up after an abandon | `ST/effect-handlers:370,390,473,502,532,665` |
| Issues a merge will close | `ST/issues:15,58` |
| Status reasons | `SD/reasons:19`; `ST/signals:47`; `SD/reasons:23`; `ST/signals:26,33,75` |
| Durable docs check | `W/shipping-adapters:307,321` |
| Observability | `ST/observability:11,37`; `W/ship-repo.e2e:122` |

### Other capabilities

| Capability | Tests |
|---|---|
| change-lifecycle | `packages/changes/tests/server/phases:631,652,660` (issues); `:505,599,568,543` (merge); `commands:229,236`, `W/change-units:177`, `commands:259` (abandon); `phases:252,275,286` (return); `:321,417,461,349,379,405` (cap) |
| composition-root | `W/shipping:54,102,162`; `W/compose:1378`; `W/shipping:406` |
| domain-contracts, forge | `CT/tests/testing/forge.ts:176,189,197,209,225,242,250,324`; `CT/tests/ports/forge/fake:288,100` |
| domain-contracts, events | `CT/tests/events/catalog:180`; `:447` (payload sample); `:380`; type level `:114-175`; `:425,334,295,265,392,238,414`; `:447` (project removed); `:452,374,462,470,481,498,505` |
| domain-contracts, git | `CT/tests/testing/git.ts:225,241,248,284,369,388,417,294,258,535` |
| durable-docs | `packages/durable-docs/tests/services/in-unit:96,120,142,189` |
| forge-gitea | `F/tests/gitea/forge-branches:39,55,63,71,80,156,166`; `forge-pulls:181` (three summary scenarios); `forge-pulls:25,51,81,98`; `forge-branches:209`; `mapping:162`; `forge-pulls:25` (duplicate) |
| forge-github | `F/tests/github/forge-branches:55,70,79,96,109,182,215,233,240`; `forge-pulls:169`; `forge-writes:76` with `forge-pulls:113`; `forge-pulls:82`; `forge.test:227`; `mapping:135`; `forge.test:236`; `forge-pulls:44` |
| orchestrator | `packages/orchestrator/tests/server/issue-label:106,126,138,158` |
| repo-workspace | `RG/tests/acceptance.e2e:473,494`; `workspace/repo-workspace:229,237,246,255,329`; `acceptance.e2e:155,195,320,249,290,127`; `git-cli.contract:12`; `git-cli:22,366`; `git-cli.http:67`; `git-cli/runner:32`; `git-cli.contract:65,121,128` |
| ui-board | `tests/e2e/board-live.check:22,36,46,57` (read, not run) |
| ui-connections-projects | `tests/web/environment/environment:47,13` |
| units-and-evidence | `packages/units/tests/server/evidence-commands:326,337,978,306`, `W/units-adapters:451`; `evidence-commands:284,369,381` |

**Matched by title and seen passing, but body not read:**
- Shipping: entries, guard, the repository contract.
- `fake.test`, and the catalog tests at `:238` to `:425`.
- GitHub `forge-pulls`, `forge-writes`, `mapping` and `forge.test`; Gitea `mapping`.
- `git-cli.test`, `git-cli.http`, `runner.test` and `git-cli.contract`.
- `repo-workspace.test:229-329`.
- The units tests other than `:306`.
- The end of `ST/publish:606`.

### Tests that prove less than their scenario

| Scenario | What is missing |
|---|---|
| Problem shown (`signals:33`) | Status `blocked`; `W/shipping.test.ts` asserts it only for a removed connection |
| New waiting reason appears live | "Moves to the top of its group" |
| Shipping problem appears live | A fixture signal stands for the failed fast-forward |
| Payloads carry their subjects; Project removed event | One shared sample test only |
| Handlers switch exhaustively | Type level only |
| Merged on the forge during a push | Squash and rebase only, on a stand-in for the Gitea API; my probe covers all four styles |

---

## 5. Design and Contract Coherence (warning only)

- [ ] Decisions in design.md match the code: D9 does not hold for a removal that fails half-way (W1); the stage table of D1 lacks one step (S4)
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

| Item | Result |
|---|---|
| D1 | Matches, except the step missing from its table (S4) |
| D2 to D8, D10, D11, D12, D12a, D12b, D13 to D15 | Match; the 401 text of D10 is now right |
| D9 | No commit is lost, but the removal can end without its work (W1) |
| D12c | Matches, and now names work that `git status` does not show |
| Contracts table and type block | Every row I compared has the planned shape, including the migration and `approval_waiting` |
| Contract deviations | All 9 entries are in the code |

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

**Commit range**: `8dafefb8..e7f46a0d` (153 commits). `apply.md` records `8dafefb8..3ff2449f`; the commit after it is that receipt.

---

## Issues

### CRITICAL

None.

### WARNING

**W1. A worktree removal that fails half-way ends as `removed` at the retry, and the folder stays.** `RG/src/workspace/worktree-lifecycle.ts:110` and `:191`; it reaches `S/server/effect-handlers.ts:151`.

- Sequence: after a merge the clean-up runs `git worktree remove`; a build still writes in the worktree, or an ignored build folder is read-only; git drops the registration and then fails on the folder. The retry finds no registered worktree, deletes the branch and ends as done, without a log entry.
- Reproduced by the parent with git: the first removal exits 255, the worktree is no longer registered and its folder is kept. By the verifier through the service on a real Gitea, with a running build and with a read-only folder.
- Effect: a leftover folder. For a unit, a later `openUnit` fails with `exists` until the folder is deleted by hand. No commit is lost. More likely since reviewers build in the change's worktree (#310).
- Fix: when the folder of the worktree exists but is not registered, answer `dirty` with that reason, so that the clean-up ends as `kept` with its warning. Closing the sessions first belongs to #238.

**W2. A project hook that rewrites commit messages makes a Ship gate approval fail whenever the export makes a commit.** `C/ship-repo.ts:117`; the message is set in `RG/src/specs-export/specs-export.ts:77`.

- Sequence: a `prepare-commit-msg` hook puts a ticket or branch in front of the message; the export commit no longer has the exact message, so it counts as other work and the approval becomes `approval-outdated`. The branch is pushed already. A second Ship gate publishes, because the export then changes nothing.
- Reproduced by the verifier through the service on a real Gitea; the parent saw such a hook change the message and read the comparison in the code.
- Effect: one more Ship gate each time, in projects with such a hook. Nothing unapproved is pushed or merged, and the message names the way out.
- Fix: compare with the sha that `exportAndPush` answers, and keep the message as the fallback after a stop. This changes `ShipRepo` and the stored shipment, so the owner decides.

### SUGGESTION

| # | Finding | Evidence | Fix |
|---|---|---|---|
| S1 | A formatter hook that rewrites the exported files makes every publish attempt add one more export commit | Reproduced on `SpecsExport`: 3 attempts, 3 commits | Skip the commit when the rendering equals the last export |
| S2 | A `pre-commit` hook over 60 s stops the export. Each synchronisation runs it again, and the shipment shows only `failed` | Reproduced: `publishing:failed` after 60 s, `specs/` left staged | #312 covers the limit; name it in `apply.md` |
| S3 | After a lost create, a merge on the forge and a lagging search index, the second pull request can be empty. After a merge commit Gitea refuses to merge it (405), also under new gates | Reproduced by hiding the search result once. The real lag was 10 to 590 ms, so this is very rare | Add this consequence to #397, item 2 |
| S4 | D1's stage table lacks the direct step from `publishing`, `open` or `merging` to `unrecorded` for an unseen merge commit | `S/server/merged-head.ts:151` | Add it to `design.md` |
| S5 | Old S1: a pull request already merged on the forge can first be refused with `worktree-dirty` | `S/server/merge-decision.ts:130` | State the order in the spec |
| S6 | Old S2: the `base-changed` and plain `merge-commit-missing` messages do not say what helps | `S/domain/problems.ts:34,37` | Extend the texts |
| S7 | Old S3 to S5: a retargeted pull request shows no problem; a return does not show that a gate is needed; `decideMerge` does not compare the current approval | `S/domain/reasons.ts:32`, `merge-decision.ts:123` | As in iteration 4 |
| S8 | Old S7 and S8: shipping is missing from the disposal order test; #372 does not name `C/loop-git.ts` | `W/compose.test.ts:1348`; text of #372 | Add both |
| S9 | 21 scenarios have no row in "Scenario → test", among them "Session state event" and "Forge item changed event" | `plan.md` | Add the rows |

---

## State of the findings of iteration 4

| Item | State |
|---|---|
| V1 | Fixed |
| V2 | Open, now W1 |
| V3 | Done (D12c) |
| S1, S3, S4, S5, S7, S8 | Open (S5, S7, S8 above) |
| S2 | Half done: only the unseen merge commit names the way out |
| S6 | Open and harmless in `wire-reviews.ts`; not checked in `wire-units.ts` |
| S9, N1 | Done |
| S10, N2 | Wrong rows corrected; 21 rows still missing (S9 above) |
| S11 | The three named assertions were added; the rest is listed in section 2 |

---

## Defect hunt of the verifier

**Race of V1** (real Gitea, adapter, service and git; every third branch had `main` merged in):

| Style | Ref named the later commit | Ref was right | Merged with the later commit | Not merged |
|---|---|---|---|---|
| squash | 9 | 11 | 0 | 5 |
| merge | 12 | 7 | 2 | 4 |
| rebase | 9 | 9 | 1 | 6 |
| rebase-merge | 12 | 10 | 0 | 3 |

There were 0 violations. All 100 ended merged with every commit and with the worktree removed.

**`containsWork`** (454 random merges with reverts, renames, empty commits, cherry-picks and merges of `main`; 1,331 later heads):
- **False negatives:** 6. In all 6, merging again on the true base does not give the merge's files either. D12b names this limit, and it errs on the safe side.
- **False positives:** 1, an empty commit that holds no work.
- **Large history:** 20,000 commits, 15,000 behind, takes about 0.95 s.
- **Clone types:** shallow and blobless clones work. A treeless clone answers `failed`; livespec makes full clones.

**Randomised model** (6,000 sequences over the fakes, with a merged head that can be named wrongly):

| Property | Violations |
|---|---|
| Unapproved commit pushed or merged | 0 |
| Merged with a failing or pending required check | 0 |
| Recorded merged without its work | 0 |
| Change stuck, or a pull request left open after an abandon | 0 |

- The same head was merged twice in some runs. In the 3,000 where I classified the cause, all 9 followed a lost create (accepted as R20).
- 24 runs ended with an open effect. The one I traced came from a removal failure I had arranged.

**Also on real Gitea:**
- A missing, pending or failed required check blocks the merge, also with `withoutChecks`.
- An agent is refused, and an unapproved local commit gives `head-moved`.
- An abandon after a lost create closes the pull request.

**What `main` brought:**
- Untracked or changed files in the worktree give `worktree-dirty`; cleaning them lets the merge go on. Ignored build output blocks nothing before the merge, but leads to W1 afterwards.
- By reading and the wired tests, I found no defect in the forge items index, the watched forge or the docs projector.

---

## Limitations

- GitHub was judged by its recorded exchanges and the code; whether it has a race like V1 was not tested.
- The probes on a real Gitea used the real service, adapter and git with fake changes and gates, and a build process instead of a reviewer session.
- For the tests named in section 4 as not read, the verifier matched the title and saw the test pass.
- The parent checked the suites, the git half of W1 and W2 and a sample of the cited lines; the other rows rest on the verifier's reading.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting W1 and W2, which no issue tracks yet
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**: run `/opsx-continue` with the worktree as working directory to create the finalize artifact, then `/opsx-archive`. Record W1 and W2 in #397.
