## Why

Durable docs live in SQLite and agents change them only through a draft delta, so a change's pull request shows no spec diff today. Reviewers on the forge need to read the spec changes next to the code, and `ship-and-merge` (#46) needs a pre-push step that puts them there. This change adds that export, owned by the application and never by an agent.

## What Changes

- New `SpecsExport` service in `@livespec/repo-git`: renders the living docs plus the change's delta (through a narrow render port satisfied by `DurableDocs`), makes `specs/` in the change worktree exactly the rendered set, commits it as `docs(specs): export <change>` with the application's git identity, and publishes `specs.exported { changeId, sha }` after the commit. It makes no commit and publishes no event when nothing changed.
- `exportAndPush`: export, then the guarded application push of `livespec/<change>`; a failed export pushes nothing. This is the only push path for change branches that `ship-and-merge` uses.
- New `RepoWorkspace` operation `commitDirectory`: under the per-clone serialisation, replace one directory of a change worktree with given files and commit it if anything changed; refuses uncommitted changes outside that directory with `dirty`.
- `GitPort` gains working-file operations (list files under a prefix, write files, remove files), implemented by the git CLI adapter and `InMemoryGit` and covered by `describeGitContract`.
- Domain event catalog gains `specs.exported` (23 → 24 types).
- Composition root binds `SpecsExport` as a singleton.

## Capabilities

### New Capabilities
- `specs-export`: rendering the change's durable docs into `specs/` on the change branch, the no-op rule, the export commit, the `specs.exported` event, export-before-push, cancellation and composition.

### Modified Capabilities
- `domain-contracts`: *Domain event catalog* adds `specs.exported`; new `GitPort` working-file requirement and contract tests.
- `repo-workspace`: new *Directory commit in a change worktree* requirement for the `commitDirectory` operation.

## Impact

- `packages/contracts`: `GitPort` (3 methods), `InMemoryGit`, `describeGitContract`, event catalog and its tests.
- `packages/repo-git`: `GitCli` working-file methods, `RepoWorkspace.commitDirectory`, new `src/specs-export/` module and exports.
- `apps/web/src/lib/server/composition`: `SpecsExportToken` and its binding.
- Every `GitPort` implementation must add the new methods (only `GitCli` and `InMemoryGit` exist).
- No new dependency, no DB migration. No UI in this change; live screens consume `specs.exported` later.
