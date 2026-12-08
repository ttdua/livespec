## Context

- `DurableDocs.render(projectId, changeId)` (package `@livespec/durable-docs`) already returns the full, deterministic `specs/` file list for the living docs with a change's delta applied.
- `RepoWorkspace` (`@livespec/repo-git`) owns change worktrees at `<clone>/.worktrees/<change>` on `livespec/<change>` and runs every operation through `Operation` (per-clone `SerialQueue`, `repo.<name>` span, outcome log). It depends only on `GitPort`, `Logger`, `Tracer`.
- `GitPort` has no way to write or delete working-tree files; only test fixtures (`InMemoryGit.writeFile`, `GitSubject.writeFile`) do.
- The application identity is already fixed in the composition root: `GitCli({ env: APP_GIT_IDENTITY })` with `livespec <livespec@localhost>`.
- `publishAfterCommit(bus, events, logger)` in `@livespec/contracts/app` is the shared after-commit publish helper.

## Goals / Non-Goals

**Goals:**
- One service call that exports and pushes a change branch; a no-op export makes no commit and no event.
- Exported `specs/` equals the rendering exactly; nothing agents put under `specs/` survives an export.
- Fully testable on `InMemoryGit` plus a real-git acceptance test with the git CLI adapter.

**Non-Goals:**
- Calling the export from the ship gate, CI reruns or merge (`ship-and-merge`).
- Blocking invalid docs (ship gate `durable-docs` check).
- The first export of project setup (`spec-init`), and post-merge export on `main`.
- Any UI or remote function.

## Decisions

1. **`GitPort` working-file methods** (public contract, `domain-contracts`): `listFiles(dir, prefix)`, `writeFiles(dir, files)`, `removeFiles(dir, paths)`. Paths are relative to the worktree root, `/`-separated; an absolute path, an empty, `.` or `..` segment is refused with `failed` (`isWorkingPath`). `prefix` must end with `/` (so `specs/` never matches `specs-old/`); the CLI passes it as a `:(literal)` pathspec. `listFiles` returns files and symlinks present in the working tree under the prefix, tracked or untracked, not excluded, sorted. Symlinks: `removeFiles` removes a link, never its target; `writeFiles` refuses with `failed` when an existing ancestor directory of a target is a symlink, so a link merged in from a unit cannot redirect a write outside the worktree. `InMemoryGit` has no symlinks; that rule is tested on `GitCli` only. Why on `GitPort` rather than a separate fs port: `InMemoryGit` models the working tree, so a second port would need hooks into it anyway, and the export must run inside the workspace's per-clone queue that only sees `GitPort`. Names avoid clashing with the existing `InMemoryGit.writeFile`/`readFile` fixture hooks.
2. **`RepoWorkspace.commitDirectory(ref: ChangeRef, { dir, files, message })`** returns `string | null` (the new commit sha, or `null` when nothing changed). Steps, checked in this order: validate `dir` (`isWorkingPath`), every file path being under `<dir>/` and no duplicate paths (else `invalid-name`, before the queue); under the clone's queue, find the change worktree with the same suffix-and-branch match `WorktreeLifecycle` uses (extracted to a shared `findWorktree` helper, because `GitCli` canonicalises worktree paths), else `not-found`, and use the returned path for every later call; status of the change worktree — any changed path outside `<dir>/`, untracked-not-excluded included (status already reports those and skips excluded paths) → `dirty`; `removeFiles` for listed files not in `files`; `writeFiles`; status again — no changed path → `null`; else `commitAll` (only `<dir>/` can be changed now). Span `repo.commitDirectory`. Generic on purpose: the workspace does not know durable docs. Uncommitted edits inside `<dir>/` are overwritten, not refused, because the export owns that directory. If `writeFiles` fails after `removeFiles`, `<dir>/` stays modified and uncommitted; the next call rewrites it, so no reset is attempted.
3. **`SpecsExport`** in `packages/repo-git/src/specs-export/`: deps `{ source: SpecsSource, workspace: SpecsWorkspace, bus, ids, clock, logger, tracer }`, where `SpecsSource = { render(p, c): Promise<readonly WorkingFile[]> }` and `SpecsWorkspace = Pick<RepoWorkspace, "commitDirectory" | "push">`. `DurableDocs` satisfies `SpecsSource` structurally, so `@livespec/repo-git` does not depend on `@livespec/durable-docs`. Methods: `export(target, opts?)` → `string | null` (the export commit sha or `null`), and `exportAndPush(target, opts)` → `{ exported: string | null }`. `target = { projectId, changeId, repo: ChangeRef }`.
4. **Event after commit**: on a non-null sha, publish one `specs.exported` domain event (`id` from `IdGenerator`, `occurredAt` from `Clock`, `projectId`, payload `{ changeId, sha }`) via `publishAfterCommit`; a handler failure is logged, never fails the export.
5. **Cancellation**: `opts.signal`; checked before render, before the commit step and before push; an aborted signal returns error `aborted` and does no later step. A commit already made stays (the next export is a no-op for it); when the abort comes after the commit, the `aborted` error carries `details: { exported: <sha> }` and the event has already been published. The push branch comes from the exported `changeBranch` helper, not a rebuilt string.
6. **Errors**: `SpecsExportErrorCode = RepoWorkspaceErrorCode | "aborted"`; workspace errors pass through unchanged so callers see `dirty`, `rejected`, `unauthorized`.
7. **Observability**: `SpecsExport` spans `specs.export` and `specs.exportAndPush`; one `info` log `specs.exported` with change and sha, one `debug` log `specs.export unchanged`; auth never logged (same rule as the workspace).
8. **Composition**: `SpecsExportToken` singleton built from `DurableDocsToken`, `RepoWorkspaceToken`, `EventBusToken`, ids, clock, logger, tracer.

## Risks / Trade-offs

- [Adding methods to `GitPort` breaks any other implementation] → only `GitCli` and `InMemoryGit` exist; both updated in the same task as the contract suite.
- [`listFiles` with the git CLI must see untracked files] → use `git ls-files --cached --others --exclude-standard -z -- <prefix>` and drop paths missing on disk; covered by contract tests on both subjects.
- [Large rendered sets write many files] → acceptable: one write per file, bounded by the project's docs.
- [Export commit races an agent commit in the change worktree] → agents commit in unit worktrees; the change worktree only gets application merges, which share the same per-clone queue.
- [An agent edits `specs/` in a unit and it merges into the change] → the next export overwrites it; the PR diff never shows it.
