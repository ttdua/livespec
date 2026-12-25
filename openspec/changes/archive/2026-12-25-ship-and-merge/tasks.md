## 1. Shipment event and check state

Blocked by: none

- [x] 1.1 Add `shipment.changed` (`changeId`, `version`) and the state `none` of `pull-request.checks-changed` to `packages/contracts/src/events/catalog.ts`; update `packages/contracts/tests/events/catalog.test.ts` to 50 types
- [x] 1.2 Handle the new type in `packages/orchestrator/src/server/event-routing.ts` and `packages/usage/src/store/facts-projector.ts`
- [x] 1.3 Add it to the board events in `apps/web/src/lib/features/board/server/board-tokens.ts`

## 2. Forge port: required checks, merge commit, branch deletion

Blocked by: none

- [x] 2.1 Extend `ForgePort`, `CheckRun` and `PullRequest`, the in-memory forge and the shared contract suite in `packages/contracts`
- [x] 2.2 Shared required-check marking in `packages/forge/src/rest/`
- [x] 2.3 GitHub adapter: required checks from protection and rulesets, merge commit, branch deletion
- [x] 2.4 Gitea adapter: required checks with Gitea's glob, merge commit, branch deletion
- [x] 2.5 Record the Gitea contract exchanges again with `packages/forge/scripts/record-gitea.ts`
- [x] 2.6 Record the GitHub contract exchanges again on the owner's sandbox repository

## 3. Close a delta inside a caller's transaction

Blocked by: none

- [x] 3.1 `applyDeltaInUnit` and `discardDeltaInUnit` in `packages/durable-docs`, sharing the decisions of the service

## 4. Closing a change through one transaction

Blocked by: 3

- [x] 4.1 `ChangeUnits` and `ChangeClosing` ports in `packages/changes`; every command runs through `ChangeUnits`; `StuckRequests` keeps only `answer`; fakes and test setups follow
- [x] 4.2 `recordMerge`, `abandon` and `returnToPhase` call `ChangeClosing`; `merge-in-progress`
- [x] 4.3 `mergeIssues` read
- [x] 4.4 Composition adapter that applies and discards the delta in the app transaction

## 5. Shipping package: domain and store

Blocked by: 1, 2

- [x] 5.1 Scaffold `packages/shipping` with its three entries, and the entries and guard tests in `tests/repo`
- [x] 5.2 Shipment type and stage transitions
- [x] 5.3 Merge decision over the checks, and the text written to the forge
- [x] 5.4 `shipping` migration, SQLite repository and repository contract suite

## 6. Shipping service: publish, watch, merge, land

Blocked by: 5

- [x] 6.1 Ports, their fakes, the per-change queue and the write helper that publishes `shipment.changed`
- [x] 6.2 Publish an approval, with the approved head, retries and a found pull request
- [x] 6.3 Read open pull requests and publish check changes; polling schedule
- [x] 6.4 Land a merged pull request, `unrecorded` included
- [x] 6.5 Merge command
- [x] 6.6 `sync` and the watcher

## 7. Shipping service: after the close, issues and status

Blocked by: 6

- [x] 7.1 In-unit transitions for a merged, abandoned and returned change, with their effects
- [x] 7.2 Issue links of a change, `issuesOf` and the `shipping.close-issues` handler
- [x] 7.3 `shipping.clean-up` and `shipping.release` handlers
- [x] 7.4 Status reasons

## 8. Wire shipping into the application

Blocked by: 4, 7

- [x] 8.1 Adapters of every shipping port in `apps/web/src/lib/server/composition/shipping-adapters.ts`, and the durable docs check of the ship phase
- [x] 8.2 `wire-shipping.ts`, tokens, migrations, effect handlers, status signals and the shipment part of `ChangeClosing`
- [x] 8.3 Start and stop with the application
- [x] 8.4 Wired tests from the approved gate to the merged and the abandoned change

## 9. Acceptance on real git, and docs

Blocked by: 8

- [x] 9.1 The repository adapter on real git: publish, fast-forward, next worktree, clean-up
- [x] 9.2 `docs/design/workbench/01-workflow.md` and `30-platform.md`
- [x] 9.3 `task check`, `task test:os` and `task e2e:journeys:replay` pass

## 10. Fix iteration 2

Blocked by: 9

- [x] 10.1 An approval whose branch head could not be read needs a new Ship gate
- [x] 10.2 `Refs` lines include the issues known by their label
- [x] 10.3 Closing keywords are replaced through HTML and any distance
- [x] 10.4 A pull request merged before it was stored is found and landed
- [x] 10.5 Technical check: a shipping problem appears live on the board
- [x] 10.6 Tests that prove the whole THEN, and "Failed row leaves no Stuck request"
- [x] 10.7 An approval that meets a merge is stored with the head of that moment and is not lost
- [x] 10.8 The approved head is read before the queue, and coverage is checked directly before the push
- [x] 10.9 `approvalWaiting` marks a waiting approval instead of a problem

## 11. Fix iteration 3

Blocked by: 10

- [x] 11.1 A worktree whose status cannot be read is `dirty`, and a failed local removal does not keep the remote branch
- [x] 11.2 A pull request deleted on the forge counts as closed while the repository is readable
- [x] 11.3 A lost access is never taken for a finished clean-up, and unreadable worktrees are logged
- [x] 11.4 A merged pull request that is gone does not block a new Ship gate, and one rule decides what is gone

## 12. Fix iteration 4

Blocked by: 11

- [x] 12.1 A merged pull request reads with the head it was merged with, proven by a recorded Gitea exchange
- [x] 12.2 Commits made after a merge are never recorded as merged or deleted
- [x] 12.3 Unsaved work in an ignored submodule keeps the worktree
- [x] 12.4 An open change dialog follows the shipment of its change
- [x] 12.5 A worktree with an initialised submodule is kept, and the status keeps the project's `ignore` settings
- [x] 12.6 A merged pull request of another branch that cannot be read does not block a publish
- [x] 12.7 The merged head is proven by a recorded GitHub exchange
- [x] 12.8 The abandon clean-up ends for a merged pull request without a readable head, and refused removals are `dirty` and logged

## 13. Fix iteration 5

Blocked by: 12

- [x] 13.1 Git tells whether a merge commit holds the work of a head, and git 2.38 is the minimum
- [x] 13.2 A merge on the forge during a push is never recorded with commits it does not hold
- [x] 13.3 Three tests assert the whole of their scenario
- [x] 13.4 A merge that git cannot repeat publishes nothing by itself, and rebased commits are recognised beside changed lines
