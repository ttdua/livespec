## Design Summary

Goal (issue ttdua/livespec#30, settled): before every push of a change branch, the application renders the living durable docs plus the change's draft delta into `specs/` in the change worktree and commits them as `docs(specs): export <change>` with the application identity, so the pull request diff shows the spec changes. An export that changes nothing makes no commit. Agents never write `specs/`. After its commit, an export publishes `specs.exported { changeId, sha }` for live screens.

Existing behaviour this builds on (no specified requirement is altered except where noted):

- `durable-docs` — *Rendered file layout*, *Decision files*, *Deterministic rendering*: `render(projectId, changeId)` already returns the full, byte-stable `specs/` file list; *Rendering after merge equals the preview* means the exported files on the branch equal what `main` gets after merge.
- `repo-workspace` — *Change worktree*, *Guarded application push*, *Workspace serialisation per clone*, *Workspace observability*: the change worktree at `<clone>/.worktrees/<change>` on `livespec/<change>` is where the export commits, and the guarded push is how the branch leaves the machine.
- `domain-contracts` — *Domain event catalog* is closed; adding `specs.exported` **alters** this requirement (23 → 24 types). *GitPort commits and history* is unchanged.

Behaviour of the export:

1. Render the change's docs (living docs with the delta applied).
2. In the change worktree, make `specs/` exactly the rendered set: write every rendered file, delete every other file under `specs/` (a removed capability's file disappears, and anything an agent wrote there is overwritten or removed).
3. If nothing under `specs/` differs from the branch head, stop: no commit, no event.
4. Otherwise commit only `specs/` with message `docs(specs): export <change>` under the application identity, then publish `specs.exported { changeId, sha }`.
5. "Export, then push" is one service call, so every application push of a change branch goes through an export first.

A change worktree with uncommitted changes outside the export is refused (`dirty`) rather than swept into the export commit.

## Alternatives Considered

### Alternative A: Export as a `RepoWorkspace` operation plus a thin exporter service (chosen)
- **Approach**: add one generic, ports-only operation to `RepoWorkspace` — "make directory `specs/` of the change worktree equal to these files and commit them if anything changed" — running under the existing per-clone serialisation and `repo.<operation>` span. A `SpecsExport` service in `@livespec/repo-git` composes: render source port (satisfied by `DurableDocs`), that workspace operation, the guarded push, and the event publish. `GitPort` gains the file primitive the operation needs (write and delete files in a worktree, list files under a prefix), implemented by the git CLI adapter and `InMemoryGit` and covered by the contract suite.
- **Pros**: export cannot race a unit merge on the same clone; `RepoWorkspace` stays ports-only and testable on `InMemoryGit`; `@livespec/repo-git` does not import `@livespec/durable-docs`; one seam for files, shared by the fake and the real adapter.
- **Cons**: extends the `GitPort` contract (domain-contracts) with file operations.
- **Why chosen**: the only option that keeps serialisation, fakes and the dependency direction all intact.

### Alternative B: Separate filesystem port in `@livespec/repo-git`
- **Approach**: a new `WorktreeFiles` port (node `fs` adapter, in-memory adapter) used by the exporter beside `GitPort`.
- **Pros**: `GitPort` contract untouched.
- **Cons**: the in-memory adapter still has to reach into `InMemoryGit`'s worktree files (new hooks anyway); two ports must agree on what a worktree is; export runs outside the per-clone serialisation unless it re-implements it.
- **Why not chosen**: same contract surface in practice, plus a race with unit merges.

### Alternative C: Commit `specs/` with git plumbing, never touching the worktree
- **Approach**: build the tree with `hash-object`/`mktree`/`commit-tree` and move the branch ref.
- **Pros**: no file writes; works even with a dirty worktree.
- **Cons**: the checked-out worktree then lags its own branch; much more adapter code; `InMemoryGit` needs a parallel model.
- **Why not chosen**: leaves the change worktree inconsistent with its branch, which every later step (unit worktrees, Verify) relies on.

## Agreed Approach

Alternative A. The export lives in module `repo-git` (capability map: "`specs/` export"), uses `DurableDocs` only through a narrow render port, adds a serialised workspace operation for "sync a directory and commit if changed", and pairs export with push in one call so no push skips it.

## Key Decisions

- `specs/` on the change branch is owned by the application: after an export it equals the rendering exactly; agent edits there never reach the pull request.
- No change under `specs/` → no commit and no `specs.exported` event (acceptance: an unchanged delta produces no commit).
- A dirty change worktree is refused, never committed into the export.
- Application identity: the identity the application's git adapter already commits with (`livespec <livespec@localhost>`, set once in the composition root as `APP_GIT_IDENTITY`, also used for unit merges); agents commit with their own git, not through it. My call; a configurable identity is not needed for v1.
- Export runs whether or not the change's docs validate: the PR shows the draft as it is; blocking invalid docs is the ship gate's `durable-docs` check (`ship-and-merge`).
- The export accepts an `AbortSignal`; its completion event is `specs.exported` (no finer progress events: the operation is short).
- `specs.exported` is a project domain event (envelope has `projectId`), added to the closed catalog.

## Open Questions

None. The issue lists none; the choices above are recorded as calls and can be corrected at this gate.
