## Why

A change can be shaped, built and reviewed in the workbench, but approving its Ship gate does nothing: no pull request opens, nobody watches CI, and nothing merges. The spec delta therefore never becomes living docs, linked issues never close and dependent changes never unblock. An abandoned change also keeps its spec locks and issue labels for ever. Every dependency is merged (#30, #32, #25, #28), so the last step of the workflow can now be built, and #47 and #55 wait for it.

## What Changes

- **Ship**: an approved Ship gate exports `specs/`, pushes the change branch and opens the pull request, or updates the one already open.
- **Watch**: pull request and check state is stored per change and published as `pull-request.checks-changed`; the board shows it as the change's status reason without a forge call per row.
- **Required checks**: the forge port marks the checks the forge requires, and lists a required check that has not reported as pending.
- **Merge**: a command only the user may give, with confirmation, always squash, refused while a deciding check is pending or failed.
- **After the merge**: main clone fast-forwarded, then the change recorded merged together with its new doc versions, then issues closed and branches and worktrees removed. Every step is repeated safely after a stop.

**Recording a merge**
- From: the change closes; its spec delta stays a draft.
- To: the change closes and the delta becomes the new doc versions in one transaction, or neither happens.
- Reason: a merged change with a draft delta leaves living docs wrong and its locks held.
- Impact: non-breaking; a merge is now also refused when the docs are invalid or in conflict.

**Abandoning a change**
- From: the change and its session close.
- To: its draft delta is also discarded, its pull request closed and its label removed from its issues with a one-line comment.
- Reason: an abandoned change must not block other work.
- Impact: non-breaking; the draft delta of an abandoned change is no longer readable.

**While a merge made in the app is being completed**, abandoning the change or returning it to an earlier phase is refused with `merge-in-progress`, and no other change of the project can be merged. If the merge cannot be recorded, all of this is allowed again.

## Capabilities

### New Capabilities

- `ship-and-merge`: from an approved Ship gate to a merged change, and the clean-up of an abandoned one.

### Modified Capabilities

- `domain-contracts`: "GitPort commits and history" lists the paths of a commit; "ForgePort pull requests" gains the required mark, the merge commit of a merged pull request and branch deletion; "Domain event catalog" lets `pull-request.checks-changed` say `none` and adds `shipment.changed`. A merged pull request keeps the head it was merged with, a pull request from a fork is marked, an unreadable merged head names its branch, and the status of a worktree marks an initialised submodule.
- `forge-github`: "GitHub check summary" and "GitHub pull requests" change accordingly; required checks and branch deletion are added.
- `forge-gitea`: "Gitea check summary" and "Gitea pull requests" change the same way.
- `change-lifecycle`: "Merge recorded", "Abandon" and "Return to an earlier phase" change as described above; "Change iterations cap" names the port that now raises the Stuck request; a read of what blocks a merge is added.
- `ui-connections-projects`: git 2.38 is the minimum.
- `units-and-evidence`: a unit worktree that cannot be removed safely is kept and logged.
- `repo-workspace`: "Worktree cleanup" says what a worktree without a readable status or folder means, and "Git CLI adapter" reads the stored history only. A worktree with an initialised submodule is kept. The main clone can be fetched without moving it.
- `durable-docs`: applying and discarding a delta inside a caller's transaction is added.
- `orchestrator`: "Limits of the issue label" is limited to the label effect of a link, because the abandon clean-up removes the label of a closed change.
- `ui-board`: "Board updates live" gains `shipment.changed`.
- `composition-root`: the wiring of shipping is added.

## Impact

- **Code**: new package `@livespec/shipping`; `packages/contracts`, `packages/forge`, `packages/changes`, `packages/durable-docs`, the event switches of `packages/orchestrator` and `packages/usage`, the board; adapters in `apps/web/src/lib/server/composition/`.
- **Database**: one new table, `shipment`, through a new `shipping` migration.
- **Dependencies**: no new third-party dependency.
- **Forge fixtures**: the recorded GitHub and Gitea exchanges are recorded again. GitHub needs a sandbox repository from the owner.
- **UI**: no new screen or remote function; the Ship gate dialog and Merge button are #55. No user journey is added, because no scenario here has the user acting on a screen.
- **Docs**: `docs/design/workbench/01-workflow.md` and `30-platform.md`.
- **Not included**: durable closing of sessions and requests (#238). A failing check is shown but not sent to the main agent; a follow-up issue is proposed for that.
