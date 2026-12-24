# Verification Report

**Change**: `ship-and-merge`
**Verified at**: `2026-12-24 15:46`
**Iteration**: `1`
**Verifier**: parent session (all suites, probes, sample of the cited lines) with independent evidence from `superspec.verifier`

Outcome: **FAIL**. Code that the user did not approve can be pushed and merged (C1).

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

**Result**: `openspec validate ship-and-merge` exit 0:

```text
Change 'ship-and-merge' is valid
```

18 warnings, all "Requirement text is very long".

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked, or each open box has a recorded reason

35 of 35 ticked, none open.

---

## 3. Requirement Evidence

- [ ] ADDED / MODIFIED: implementation evidence (file / line): 41 of 43 pass, 2 fail
- [x] REMOVED: not applicable, the deltas remove nothing
- [x] RENAMED: not applicable, the deltas rename nothing

`S` = `packages/shipping/src`, `C` = `apps/web/src/lib/server/composition`.

| Capability | Requirement | Op | Result | Production evidence, unmet sentences |
|---|---|---|---|---|
| change-lifecycle | Merge issues read | ADDED | Pass | `packages/changes/src/server/phases.ts:71`; `domain/phase-moves.ts:105` |
| change-lifecycle | Merge recorded | MODIFIED | Pass | `phases.ts:46,59`; `C/change-units.ts:68` |
| change-lifecycle | Abandon | MODIFIED | Pass | `server/commands.ts:146`; `C/change-units.ts:68`; `S/server/in-unit.ts:48` |
| change-lifecycle | Return to an earlier phase | MODIFIED | Pass | `phases.ts:152`; `domain/return.ts:47` |
| change-lifecycle | Change iterations cap | MODIFIED | Pass | `phases.ts:152`; `C/change-units.ts:27` (only the port names changed) |
| composition-root | Shipping wiring | ADDED | Pass | `C/wire-shipping.ts:72,112,176,205`; `C/compose.ts:249,380`; `C/wire.ts:404` |
| domain-contracts | ForgePort pull requests | MODIFIED | Pass | `packages/contracts/src/ports/forge/port.ts:65,67,87,136` |
| domain-contracts | Domain event catalog | MODIFIED | Pass | `contracts/src/events/catalog.ts:122,173` |
| domain-contracts | GitPort commits and history | MODIFIED | Pass | `ports/git/port.ts:92`; `repo-git/src/git-cli/git-cli.ts:270` |
| durable-docs | Closing a delta inside a caller's transaction | ADDED | Pass | `durable-docs/src/services/in-unit.ts:19,35`; `change-lifecycle.ts:35,45` |
| forge-gitea | Gitea required checks | ADDED | Pass | `forge/src/gitea/branches.ts:14`; `context-glob.ts:124`; `rest/required-checks.ts:21` |
| forge-gitea | Gitea branch deletion | ADDED | Pass | `gitea/branches.ts:35` |
| forge-gitea | Gitea check summary | MODIFIED | Pass | `gitea/checks.ts:24,42` |
| forge-gitea | Gitea pull requests | MODIFIED | Pass | `gitea/mapping.ts:140-150` |
| forge-github | GitHub required checks | ADDED | Pass | `github/branches.ts:25,47`; `rest/retry.ts` (`decide`) |
| forge-github | GitHub branch deletion | ADDED | Pass | `github/branches.ts:72` |
| forge-github | GitHub check summary | MODIFIED | Pass | `github/checks.ts:23-47` |
| forge-github | GitHub pull requests | MODIFIED | Pass | `github/mapping.ts:151-155` |
| orchestrator | Limits of the issue label | MODIFIED | Pass | `orchestrator/src/server/issue-label.ts:37,47` |
| ui-board | Board updates live | MODIFIED | Pass | `apps/web/src/lib/features/board/server/board-tokens.ts:13` (test gap: WARNING 4) |
| ship-and-merge | Shipping package | ADDED | Pass | `packages/shipping/package.json`; `S/index.ts`; `tests/repo/shipping-*.test.ts` |
| ship-and-merge | Shipment record | ADDED | Pass | `S/store/migrations.ts:4`; `rows.ts:93`; `shipment-repository.ts:6` |
| ship-and-merge | Shipment events | ADDED | Pass | `S/server/write.ts:30,44`; `sync.ts:52`; `read-schedule.ts:25` |
| ship-and-merge | Publishing on Ship gate approval | ADDED | Pass | `S/server/publish.ts:31,39,248`; `put-pull.ts:13` |
| ship-and-merge | Approval after the pull request was merged | ADDED | Pass | `publish.ts:169,213` (SUGGESTION 4) |
| ship-and-merge | Only approved work is published | ADDED | **Fail** | `publish.ts:71,193`; `C/ship-repo.ts:109`. "First attempt" and "later attempt MUST NOT push" (CRITICAL 1) |
| ship-and-merge | Publishing survives failures and stops | ADDED | Pass | `publish.ts:92,233`; `find-pull.ts:12,40`; `effect-handlers.ts:141,157` (WARNING 3 is outside its wording) |
| ship-and-merge | Pull request text | ADDED | **Fail** | `S/domain/pull-text.ts:5-10,41`; `server/text.ts:11`. "one line `Refs #<n>` per linked issue" and "MUST contain a closing keyword" (WARNING 1, 2) |
| ship-and-merge | Watching pull requests | ADDED | Pass | `S/server/sync.ts:70`; `read-pull.ts:65`; `watcher.ts:22` |
| ship-and-merge | Checks that decide the merge | ADDED | Pass | `S/domain/merge-checks.ts:12` |
| ship-and-merge | Merge command | ADDED | Pass | `S/server/merge.ts:142`; `merge-decision.ts:55,88,109` (SUGGESTION 1) |
| ship-and-merge | One merge at a time | ADDED | Pass | `merge.ts:60,118`; `in-unit.ts:64` |
| ship-and-merge | Squash merge | ADDED | Pass | `S/server/squash.ts:22,29,66` |
| ship-and-merge | Landing a merged pull request | ADDED | Pass | `S/server/land.ts:42,68`; `C/ship-repo.ts` (`updateMain`) |
| ship-and-merge | Merge that cannot be recorded | ADDED | Pass | `land.ts:28,48,84` |
| ship-and-merge | Merge made on the forge | ADDED | Pass | `read-pull.ts:65`; `publish.ts:126,169`; `land.ts:28` |
| ship-and-merge | Closing issues after a merge | ADDED | Pass | `effect-handlers.ts:40,85,103` (SUGGESTION 2) |
| ship-and-merge | Clean-up after a merge | ADDED | Pass | `effect-handlers.ts:124`; `C/ship-repo.ts:211,234` (#238 race) |
| ship-and-merge | Clean-up after an abandon | ADDED | Pass | `effect-handlers.ts:157,168` (SUGGESTION 3) |
| ship-and-merge | Issues a merge will close | ADDED | Pass | `S/server/issues.ts:63` |
| ship-and-merge | Shipping status reasons | ADDED | Pass | `S/domain/reasons.ts:41`; `server/signals.ts:9` |
| ship-and-merge | Durable docs check of the ship phase | ADDED | Pass | `C/shipping-adapters.ts:165`; `C/wire.ts:404` |
| ship-and-merge | Shipping observability | ADDED | Pass | `S/server/shipping-service.ts:30`; `sync.ts:12`; `domain/problems.ts` |

---

## 4. Scenario Coverage

- [ ] Every scenario maps to a test: "Failed row leaves no Stuck request" has none, "Shipping problem appears live" is not proven (W4, W6)
- [x] The project test command was run fresh in this step

All runs on `8f9d26a6`, in the worktree:

| Command | Exit | Result |
|---|---|---|
| `task check` (lint, unit, Rust, Go, web build) | 0 | unit: 9487 pass, 4 skip, 0 fail |
| `task test:os` | 0 | 16 pass, 1 skip, 0 fail |
| `LIVESPEC_E2E_PORT=4461 task e2e:playwright` | 0 | 173 pass |
| `task e2e:journeys:replay` | 0 | 176 pass, 220 replayed |

The first journeys run ended with exit 201 and no test run: Vite refused a second dev server beside the Playwright one, which this verification had started at the same time. The run above was made alone.

`✓` below means that the test arranges the WHEN and proves the THEN.

✓ means the test arranges the WHEN and proves the THEN. `S` = `packages/shipping/tests`, `W` = `tests/web/composition`.

### ship-and-merge

| Test file | Scenarios (✓) | Weaker, renamed or moved |
|---|---|---|
| `tests/repo/shipping-entries`, `shipping-guard` | Entries resolve; Domain stays pure | none |
| `S/testing/repository-contract.ts` | Restart keeps the shipment; Stale write is refused | Plan says `S/store/repositories.test.ts`, which runs this suite |
| `S/server/read-pull.test.ts` | One query for a project; Check result is stored and published once; Failed read keeps the state | none |
| `S/server/sync.test.ts` | Project without CI; Approval missed before a stop; Polling slows down when checks are settled; Stop during the merge; Synchronisation during a slow merge | Project without CI: plan says `read-pull` |
| `S/server/publish.test.ts` | Approval opens the pull request; Second approval updates the same pull request; New gate in the same iteration publishes again; Pull request closed on the forge is replaced; Remaining commits get their own pull request (suffixed `%s`); Second pull request fails once (suffixed `%s`); Approval after the docs were repaired; Commit after a failed publish; Export commit does not outdate the approval; Return during a failing publish; Dirty worktree blocks the publish; Pull request created before a stop is found again; Abandoned during the publish | Unapproved gate publishes nothing: no open request is arranged, only the absence of an approval |
| `W/shipping-adapters.test.ts`, `W/ship-repo.e2e.test.ts` | Invalid docs block the merge; Other phases are not checked | Code under the export message: `hasOtherCommits` only; not "nothing pushed or merged, `approval-outdated` and `head-moved`" |
| `S/server/effect-handlers.test.ts` | Fork with the same branch name; Last change closes the issue; Issue with another open change stays open; Issue created by a Shaping; Repeat after the comment; Label of an unknown change (`%s`); Abandoned change does not keep an issue open; Branch and worktrees removed; Unmerged work is kept; Unmerged unit branch is kept; Repeated clean-up; Abandon with a pull request; Pull request merged unseen; Abandon before any pull request; Forge unreachable during the abandon; Nothing on the forge | Fork: plan also names `publish.test`, not there. Stop during an abandoned publish: a `describe` name, not a test title; assertions hold. The two "kept" scenarios share one fake body; real proof is in `ship-repo.e2e` |
| `S/domain/pull-text.test.ts` | Standard description; Closing keyword is defused; Closing keyword in markup; Change without a delta or issues | none |
| `S/server/watcher.test.ts` | Stopped watcher reads nothing | none |
| `S/domain/merge-checks.test.ts` | Optional failure does not block; Required check pending or failed; No required check; No checks right after the push | none |
| `S/server/merge.test.ts` | Merge refused while a required check is pending or failing; Stored state is not trusted; Only the user merges; Merge needs confirmation; No CI needs an acknowledgement; Commit after the approval; Commit pushed outside the application; Pull request retargeted on the forge; Unmet exit condition; Another change is landing; Return while the forge is read (also in `in-unit`); Merge is a squash; Answer lost after the forge merged; Forge refuses the merge (`%s`); Repeated merge command | Pull request closed after a lost answer: the return's answer is not asserted |
| `S/server/in-unit.test.ts` | Abandon while the forge merges (`%s`) | none |
| `W/shipping.test.ts`, `W/ship-repo.e2e.test.ts` | Next worktree starts from the merged code | none |
| `S/server/land.test.ts` | Abandon after a refused record; New commits are not recorded as merged; Dirty main clone after a refusal; Merge commit removed from the integration branch; Merged on the forge; Unpushed commits; Merged while a second publish fails; Merged while the change is in build (reasons half in `signals.test`) | Problem reaches the board: exact count for the first failure not asserted. Main clone cannot be fast-forwarded: no dependent B, no local commit. Stop between the merge and the record: doc versions not asserted. Living docs changed by another merge: the return's answer is not asserted |
| `S/server/issues.test.ts` | Issues listed for the Ship gate; Forge unreachable (`%s`) | none |
| `S/server/signals.test.ts` | Pull request without checks; Returned change (failed-publish half in `reasons.test`) | Problem shown: `blocked` status not asserted here (it is in `W/shipping.test`, connection-removed test) |
| `S/domain/reasons.test.ts` | CI running; Ready and failed checks | Plan says `signals.test` |
| `S/server/observability.test.ts` | Refused merge is traced; Token stays out of logs | none |

### Other capabilities

| Capability and test file | Scenarios (✓) | Weaker, renamed or moved |
|---|---|---|
| composition-root: `W/shipping.test.ts`, `W/compose.test.ts` | Approved gate opens a pull request in the wired app; Merged change in the wired app; Abandoned change in the wired app; Data directory from before the shipping migrations; Watcher stops on dispose | none |
| change-lifecycle: `changes/tests/server/phases.test.ts` | Issues without a write; Nothing blocks; Change outside ship; Merge needs the Ship gate; Merge satisfies dependents; Refused delta keeps the change open; Back to any earlier phase; Forward or same phase is refused; Return during a merge; The cap raises Stuck; An allowing answer moves past the cap; An unanswered Stuck request does not move; Failed Stuck request leaves no row; Row without a request gets its request | Merge and doc versions commit together: fake closing; doc proof is `W/change-units` "a throw after the apply…". Failed row leaves no Stuck request: WARNING 6 |
| change-lifecycle: `commands.test.ts`, `W/change-units.test.ts` | Abandoned name stays taken; Dependent of an abandoned change; Abandon releases spec locks; Abandon during a merge | none |
| durable-docs: `tests/services/in-unit.test.ts` | Applied delta rolls back with the caller; Committed apply publishes through the caller; Refusal writes nothing; Discard inside a unit | none |
| domain-contracts: `contracts/tests/testing/forge.ts` | Pull request lifecycle; Pull request without checks; Squash merge requires the expected head; Squash merge closes the pull request; Merged pull request cannot merge again; Closed pull request; Deleted branch | none |
| domain-contracts: `tests/ports/forge/fake.test.ts` | Pull request from a fork; Required check that has not reported | none |
| domain-contracts: `tests/testing/git.ts` | Commit records message and trailers; Nothing to commit; Dirty status lists changed paths; Ancestry is reported; Paths of a commit | none |
| domain-contracts: `tests/events/catalog.test.ts` | Session activity event; Workflow outcome events; Input and routing events; Change lifecycle events; Request round events; Docs live signals; Shaping lifecycle events; Units changed event; Chat message event; Scouts changed event; Shipment changed event | Other names: Catalog is closed and complete ("lists the 50 types…"), Decider event with a tier move ("decider.decided carries an optional tier"), Reviews changed event. Type-level only or no named test: Payloads carry their subjects, Handlers switch exhaustively, Project removed event |
| forge-github: `forge-branches.test.ts` | Branch protection marks its checks; Ruleset adds a required check; Rules are not readable; Rate limit does not hide a required check; Secondary rate limit does not hide a required check; Rules read fails; Branch deleted; Branch already gone; Protected branch | none |
| forge-github: `forge.test.ts`, `forge-pulls`, `forge-writes`, `mapping` | Merged state; Test merge commit is ignored; Pull request from a fork (`mapping`); Head without checks or statuses; Pull request comment and close; Update without body keeps the body untouched; Duplicate pull request | All but the first two are under other titles or files than the plan says; comment and close are split across `forge-writes` and `forge-pulls` |
| forge-gitea: `forge-branches.test.ts` | Named check is required; Pattern matches several checks; Pattern without a report; Rate limit does not hide a required check; Status check switched off; Branch deleted; Branch already gone; Merged state | none |
| forge-gitea: `forge-pulls`, `mapping` | Head without statuses; Warning fails the summary; Pending status; Pull request body carries the marker; Update without body keeps the body untouched; Pull request from a fork; Duplicate pull request | Other titles (e.g. "getChecks summarises statuses"); fork is in `mapping`, not `forge-pulls` |
| orchestrator: `issue-label.test.ts` | Closed change is left alone; Label that was there before stays; Stop after the label was written; Unavailable forge does not undo the attach | none |
| ui-board: `tests/e2e/board-live.e2e.ts` | Created change appears live; Linked issue appears live | New waiting reason appears live: "moves to the top of its group" not asserted. Shipping problem appears live: WARNING 4 |

---

## 5. Design and Contract Coherence (warning only)

- [ ] Decisions in design.md match the code: D4 and D12 differ
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

`S` = `packages/shipping/src`, `C` = `apps/web/src/lib/server/composition`.

| Item | Result |
|---|---|
| D1 stages | Matched: `S/domain/transitions.ts` |
| D2 watcher repair path | Matched: `sync.ts`, `watcher.ts` |
| D3 outbox effects | Matched: `domain/effects.ts`, `effect-handlers.ts` |
| D4 approval identity | **Mismatch:** an unreadable head also widens the gap |
| D5 `merging` first | Matched: `merge.ts`, `squash.ts`. Extra: a stale decision when another merge was recorded meanwhile |
| D6 `ChangeClosing` | Matched: `changes/src/server/ports.ts`, `C/change-units.ts` |
| D7 docs check | Matched: `C/shipping-adapters.ts` |
| D8 forge merges | Matched: `land.ts`, `publish.ts` |
| D9 clean-up | Matched: `C/ship-repo.ts`. Extra: foreign or detached worktrees are kept |
| D10 required checks | Matched in behaviour; "not shown" is decided on 403/404 (R2), and the glob is a custom matcher |
| D11 polling | Matched: `read-schedule.ts`, `domain/schedule.ts` |
| D12 lost create, queue | **Partial mismatch:** `release` uses `findPulls` (all PRs, number order), not the title-first search |
| D13 forge text | Matched, apart from the 200-character gap limit |
| D14 issues | Matched: `issues.ts` (not applied to PR text, WARNING 1) |
| D15 event | Matched |

**Contracts table**, all matched:

| Entries | File |
|---|---|
| `shipment.changed`; check state `none` | `contracts/src/events/catalog.ts` |
| `CheckRun.required`; `PullRequest.mergeSha` and `fromFork`; `ForgePort.deleteBranch` | `ports/forge/port.ts` |
| `GitPort.changedPaths` | `ports/git/port.ts` |
| `InMemoryForge` hooks | `contracts/tests/ports/forge/fake.ts` |
| `applyDeltaInUnit`, `discardDeltaInUnit`, `DocsInUnitDeps`, `DocsUnit` | `durable-docs/src/services/in-unit.ts` |
| `ChangeUnits`, `BoundPorts`, `ChangeClosing`, `StuckRequests`, `ChangesServiceDeps`, `ChangeErrorCode`, `mergeIssues` | `packages/changes/src` |
| `Shipment`, `ShippingService`, the six ports, the in-unit functions | `packages/shipping/src` |
| Effect kinds, payloads and keys; table `shipment` | `domain/effects.ts`; `store/migrations.ts` |
| `changeUnitsOf`, `shipDocsCheckOf`, `ShippingToken`, `ShippingWatcherToken` | `C/` |

- **Code block:** every listed type and function matches. `ForgeTarget`, `CloseAnswer` and `ChangeIssues` name shapes the plan wrote inline.
- **`apply.md` deviations:** `fromFork`, `openForkPull` and `changedPaths` are all present.
- **Not listed in the plan (`packages/shipping`):** `ShippingDeps`, `ChangeQueue`, the service and watcher factories, `SYNC_INTERVAL_MS`, `shippingEffectHandlers`, `ShipmentRepository(Factory)`, `ShipmentTable` and the exported domain helpers.
- **Not listed (app and forge):** the `ship*Of` adapters, `bindShipping`, `startShipping`, `AppAdapters.changeUnits`, `mergeBlockers`, `markRequired`, `contextMatcher` and `Expected.limitInMessage`.
- **Not listed (behaviour changes in `repo-git`):**
  - `removeWorktree` now answers `dirty` for an unreadable folder and accepts a missing one.
  - `removeChange` handles unreadable worktrees.
  - All git reads ignore replacement refs, grafts and the commit-graph.
  - Byte order marks are kept.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

**Commit range**: `1c86ac1a..8f9d26a6` (59 commits). `apply.md` records `1c86ac1a..69b45c98`; the commits after it change only `apply.md` and `docs/design/workbench/10-user-and-web-ui.md`.

---

## Issues

### CRITICAL

**C1. A commit made after the approval is published and merged when the branch head was unreadable at the first attempt.** `packages/shipping/src/server/publish.ts:71` (`recordHead`) and `:193` (`s.approvedHead ?? head`).

- Reproduced twice, by the verifier and by the parent: `head` fails once, the Ship gate is approved, commit `c2` is made, `sync()` runs. The shipment is `open` with `approvedHead: "c2"`, `c2` is pushed, and the merge of `c2` answers `ok` and records the change merged.
- Breaks "Only approved work is published" and the scenario "Commit after a failed publish". `plan.md` Task 6 step 2 asks for this behaviour, and `publish.test.ts` "a head that cannot be read is stored by the next attempt" pins it.
- Fix: a publishing attempt that has no approved head must not take over the head it finds later. Set `approval-outdated`, so that a new Ship gate is needed; correct plan Task 6 step 2 and design D4; replace the pinning test by the probe.

### WARNING

- **W1. `Refs` lines miss issues known only by their label.** `packages/shipping/src/server/text.ts:11`. Reproduced by the parent: for a change created by a Shaping, issue 12 with the label `livespec:per-ip-cap` is closed after the merge, but the pull request has no `Refs #12`. Fix: use the issue set of `issues.ts:30`.
- **W2. Closing keywords pass through HTML and long gaps.** `packages/shipping/src/domain/pull-text.ts:5`. `<b>Fixes</b> #12`, `Fixes <!-- c --> #12`, `Fixes&nbsp;#12` and gaps over 200 characters stay. Whether a forge closes on them was not checked. Fix: skip tags, comments and entities, or write the limits into the requirement.
- **W3. A pull request created before a stop and merged on the forge before the restart is not found.** `packages/shipping/src/server/find-pull.ts:12` searches open ones only; a second pull request is opened. Fix: search merged ones too, or record the limit in an issue.
- **W4. "Shipping problem appears live" is not proven.** Only the event list is tested (`tests/web/board/board-tokens.test.ts`). `proposal.md` says no journey is needed. Fix: add a check to `tests/e2e/board-live.e2e.ts`.
- **W5. Some tests assert less than their THEN**: "Main clone cannot be fast-forwarded" (change B), "Stop between the merge and the record" (doc versions), "Problem reaches the board" (count of the first failure), "Code under the export message" (push and merge). Fix: add the assertions.
- **W6. "Failed row leaves no Stuck request" has no test of its name.** The nearest is `tests/web/composition/stuck-requests-adapter.test.ts:86`. The gap is older than this change. Fix: add the named test to `phases.test.ts`.
- **W7. Coherence**: D12 says that the abandon clean-up uses the title-first search, the code reads every open pull request of the branch; the changed behaviour of `packages/repo-git` is not in a delta spec. Fix: correct D12 and add the `repo-workspace` delta.

### SUGGESTION

- `merge-decision.ts:116`: a pull request already merged on the forge can be refused with `worktree-dirty` first; the watcher lands it anyway. Clarify the order in the spec.
- "Closing issues after a merge" reads wider than D14 for a label added by hand to a change without a Shaping. Clarify the sentence.
- "Clean-up after an abandon": a shipment that was being published still needs a forge call. Clarify "SHALL cause no forge call".
- `tests/repo/shipping-guard.test.ts` does not refuse third-party imports outside `domain/`.
- Scenario → test in `plan.md` names some files that differ from the real ones (section 4).

---

## Limitations

- No live GitHub or Gitea was used in this step; the adapters run on recorded and hand-written exchanges.
- Known gaps of `apply.md` that touch a requirement in a narrow race: a commit made between the clean-up's check and the removal (#238), and a commit that slips in during a push (R8; it cannot be merged).
- The parent checked 30 of the cited lines and both probes; the other rows rest on the verifier's reading.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [ ] PASS_WITH_WARNINGS
- [x] FAIL: fix the cause, then re-apply (iteration 2)

**Next step**: run `/opsx-apply` for iteration 2 of 5. C1 must be fixed; W1 is a requirement gap and belongs in the same iteration. Then run `/opsx-verify` again.
