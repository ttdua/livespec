## Why

The workbench must own its checkouts: agents work in isolated worktrees, units merge into their change, and only the application may publish code. Today `@livespec/contracts` defines `GitPort` with an in-memory fake, but nothing manages clones or worktrees and no adapter runs real git, so later changes (verify-runner, specs-export, ship-and-merge, ui-connections-projects) have nothing to build on.

## What Changes

- New package `@livespec/repo-git` with a `RepoWorkspace` service that:
  - clones a project to `<projects root>/<owner>/<repo>` over HTTPS with a per-call token and reuses an existing clone that has the same `origin`;
  - sets `remote.origin.pushurl` to `disabled://agents-cannot-push`;
  - opens change worktrees, unit worktrees, merges a unit into its change and cleans worktrees and branches up;
  - fast-forwards the main clone's integration branch;
  - pushes `livespec/*` branches with an explicit URL and token;
  - adds skill-link patterns to `.git/info/exclude`.
- A git CLI adapter of `GitPort` in the same package that passes the shared `describeGitContract` suite. Credentials reach git through the environment of one command and are never written to `.git/config`.
- `GitPort` gains `deleteBranch`. `InMemoryGit` and the contract suite gain it too.
- The composition root binds the git adapter and the workspace service.

**GitPort repositories and worktrees**
- From: clone, config, excludes, fetch, add, list and remove worktrees.
- To: the same operations plus deletion of a local branch.
- Reason: cleanup removes unit and change branches.
- Impact: non-breaking for callers. `GitSubject` gains a required fixture hook, `readExcludes`. Its only implementer today is the `InMemoryGit` subject, which is updated in this change.

## Capabilities

### New Capabilities
- `repo-workspace`: main clones under the projects root, push guard, change and unit worktrees, unit merge, cleanup, main clone fast-forward, guarded push, skill-link excludes, and the git CLI adapter.

### Modified Capabilities
- `domain-contracts`: requirement *GitPort repositories and worktrees* adds local branch deletion.

## Impact

- New: `packages/repo-git` (`@livespec/repo-git`). It depends on `@livespec/contracts` only and spawns the `git` binary through Bun.
- Changed: `packages/contracts/src/ports/git/port.ts`, `fake.ts` and `src/testing/git.ts` (new `deleteBranch`).
- Changed: `apps/web/src/lib/server/composition/` (tokens, `wireApp`, `composeApp`) plus the web app manifest.
- Runtime: needs a `git` binary on `PATH` (2.32 or later) on the host where the daemon runs.
- Unblocks verify-runner #29, specs-export #30, ship-and-merge #46 and ui-connections-projects #50.
