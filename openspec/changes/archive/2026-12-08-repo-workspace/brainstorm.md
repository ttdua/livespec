## Design Summary

`repo-workspace` gives the workbench its local checkouts: one main clone per project, one worktree per change, one worktree per implemented unit, the merge of a unit into its change, the fast-forward of the main clone after a change merges, cleanup, and the only path by which code leaves the machine: the application's guarded push.

Scope, out of scope and acceptance criteria are settled by issue ttdua/livespec#28 and the linked design sections (01-workflow › Worktrees, › Agents cannot push, › Ship, PR and merge; 10-user-and-web-ui › Projects; 30-platform › Delivery without manual installation). The issue lists no open questions; this brainstorm confirms the design and records the points the issue leaves implicit.

What it delivers:

- **Main clone**: `<projects root>/<owner>/<repo>`, cloned over HTTPS with the token passed for that one command; the stored `origin` URL holds no credentials. An existing folder whose `origin` is the same repository is reused; a folder with a different `origin` is refused, never overwritten.
- **Push guard**: every clone gets `remote.origin.pushurl = disabled://agents-cannot-push`, so an agent's plain `git push` from the clone or any worktree fails with a message naming the disabled URL.
- **Change worktree**: `<clone>/.worktrees/<change>` on branch `livespec/<change>`, cut from the integration branch.
- **Unit worktree**: `<clone>/.worktrees/<change>--<unit>` on branch `livespec/<change>--<unit>`, cut from the change branch.
- **Unit merge**: the unit branch is merged into the change branch in the change worktree; a conflict is returned with the conflicting paths and leaves the change worktree untouched. Nothing is resolved automatically.
- **Cleanup**: remove a unit worktree and its branch; remove a change worktree and its branch.
- **Main clone fast-forward**: fetch, then fast-forward the integration branch to `origin/<integration branch>`; a refusal is reported as a failure the project can surface as a blocking problem.
- **Guarded push**: the application pushes a branch to the explicit HTTPS URL of `origin` with a token supplied for that call.
- **Skill link excludes**: patterns for delivered skill links are added to `.git/info/exclude`, without duplicates, so they never show up as changes.
- **Real git adapter**: a git CLI implementation of `GitPort` that passes the existing `describeGitContract` suite.

Existing requirements involved:

- `domain-contracts` › *GitPort repositories and worktrees*, *GitPort commits and history*, *GitPort merges and pushes*, *Git failures*: the workspace is built on these operations; the new git CLI adapter must satisfy them.
- `domain-contracts` › *Port contract suites*: the adapter runs `describeGitContract` like the fake.
- `domain-contracts` › *Logger port* / *Tracer port*, `composition-root` › *Composition root*: the adapter and service log and trace through the ports and are bound in the composition root.
- **Altered requirement**: `domain-contracts` › *GitPort repositories and worktrees* gains branch deletion (needed by cleanup); the fake and the contract suite gain it too. No existing scenario changes.

## Alternatives Considered

### Alternative A: Workspace service over `GitPort` plus a git CLI adapter in this change
- **Approach**: a `RepoWorkspace` service that only talks to `GitPort` (tested against `InMemoryGit`), plus a git CLI adapter that passes the shared contract suite and is bound in the composition root. `GitPort` gains branch deletion.
- **Pros**: domain logic tested fast against the fake; the adapter is proved by the same suite as the fake; acceptance criteria that need real git (disabled push URL message, real push) are testable end to end; later changes (`verify-runner`, `specs-export`, `ship-and-merge`) reuse both.
- **Cons**: adds a port operation, so `domain-contracts` spec, fake and suite are touched.
- **Why chosen**: see Agreed Approach.

### Alternative B: Workspace service only, git adapter left to a later change
- **Approach**: build the service against `InMemoryGit` and leave the real adapter for whichever change first needs it.
- **Pros**: smaller change.
- **Cons**: the acceptance criteria "plain `git push` fails with the disabled URL message" and "the application push succeeds" cannot be verified; no change in the breakdown owns the adapter, so it would be built ad hoc by `verify-runner` or `ship-and-merge`.
- **Why not chosen**: fails the issue's acceptance criteria.

### Alternative C: Cleanup without a port change (shell out from the service)
- **Approach**: delete branches by calling git directly from the workspace service.
- **Pros**: no change to `domain-contracts`.
- **Cons**: breaks the ports-and-fakes rule; the service could no longer be tested against the fake.
- **Why not chosen**: violates the architecture the other changes rely on.

## Agreed Approach

Alternative A. The service holds the naming and safety rules (paths, branch names, push guard, origin reuse, conflict reporting) and depends only on `GitPort`, `Logger` and `Tracer`. The git CLI adapter is the single place that runs `git`, and is accepted by the existing contract suite plus the extended branch-deletion scenarios. Real-git tests cover the acceptance criteria that only real git can show.

## Key Decisions

- **The git CLI adapter is part of this change.** No other change in the breakdown owns it, and two acceptance criteria need it.
- **`GitPort` gains branch deletion**, as a modification of the `domain-contracts` requirement; the fake and the contract suite follow.
- **The projects root is an input**, defaulting to `$HOME/ls_projects`. The setting belongs to `project-settings` (#19), which is not merged yet; the caller passes the root, and the returned clone path is what the Project stores.
- **The token is an input per call.** Tokens belong to `forge-accounts` (#31); the workspace never stores or reads a token itself.
- **No dependency on open changes.** Only `domain-contracts` (#18) and `composition-root` (#72) are dependencies, both merged. The projects root and the token are plain values handed in by the caller, so nothing imports `project-settings` (#19) or `forge-accounts` (#31), which run in parallel in wave 5; `ui-connections-projects` (#50) and `ship-and-merge` (#46) connect the three later.
- **Unit branches are named `livespec/<change>--<unit>`**, mirroring the unit worktree folder (the design names only the folder).
- **Reuse means same repository, not same string**: two `origin` URLs that differ only in credentials, a trailing `.git` or a trailing slash name the same repository. A folder with any other `origin`, or a non-repository folder, is refused.
- **Cleanup is local only.** Deleting the remote `livespec/*` branch belongs to the forge and `ship-and-merge` (#46).
- **Who calls these operations is out of scope.** The change lifecycle, the unit flow, Verify, the PR and the squash merge are other changes; this one exposes the operations and their outcomes.

## Open Questions

None. The issue lists none, and the points above follow from the issue, the linked design and the merged dependencies.
