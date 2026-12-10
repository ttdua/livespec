## Why

Adding a project runs one long `git clone` that shows nothing for minutes and cannot be stopped. The add-project screen of `ui-connections-projects` (#50) needs live progress and a Cancel button, and the remote functions rules (`30-platform.md` §1b) require long operations to publish events. `repo-workspace` shipped before those rules, so this follow-up closes the gap first.

## What Changes

**Clone progress and cancel in `GitPort`**
- From: `clone(url, dir, auth?)` is one opaque call.
- To: `clone(url, dir, auth?, { signal?, onProgress? })`; progress is parsed from `git clone --progress`; an aborted signal kills git and removes the partial directory (`failed` with `details.cancelled`).
- Impact: non-breaking, the new argument is optional; `InMemoryGit` and the contract suite cover it.

**Clone events from `ProjectClones`**
- From: nothing is published while cloning.
- To: `openProject(ref, { url, auth, signal?, events?: { projectId, host } })` publishes throttled `project.clone-progress` (at most once per 250 ms, ends at 100 %) and `project.clone-finished { outcome }` (`succeeded`, `failed`, `cancelled`).
- Impact: both events join the domain event catalog (30 → 32 types); `RepoWorkspaceDeps` gains optional `bus`, `clock`, `ids` and a timer.

Out of scope: the add-project screen and the composition root wiring of the bus into `RepoWorkspace`.

## Capabilities

### New Capabilities
<!-- None. -->

### Modified Capabilities
- `repo-workspace`: clone progress events, clone cancellation, git CLI progress parsing and cancel; the package requirement allows the optional event bus, clock and id generator.
- `domain-contracts`: the domain event catalog gains `project.clone-progress` and `project.clone-finished`; the `GitPort` clone signature gains progress and cancel. Added beyond the issue's capability list because the catalog requirement names the exact 30 types and says a new event MUST be added to it.

## Impact

- `packages/contracts`: `events/catalog.ts` and its test, `ports/git/port.ts`, `ports/git/fake.ts`, `testing/git.ts`.
- `packages/repo-git`: `git-cli/git-cli.ts`, `git-cli/exec.ts` and `git-cli/runner.ts` (streaming stderr and abort), a new progress parser, `workspace/project-clones.ts`, `workspace/repo-workspace.ts`, a new clone-events throttle (reuses the shape of `verify/throttle.ts`).
- No new dependency, no database change.
