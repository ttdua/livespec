## 1. GitPort working files and `specs.exported`

Blocked by: none

- [x] 1.1 Add `specs.exported { changeId, sha }` to `EventPayloads` and `EVENT_TYPES` in `packages/contracts/src/events/catalog.ts`; update `catalog.test.ts` (24 types, sample, payload check)
- [x] 1.2 Add contract tests to `describeGitContract` (`packages/contracts/src/testing/git.ts`) for "GitPort working files" and "GitPort working file paths" (written files listed and committed, untracked files listed, removed file leaves the next commit, path escape refused, prefix does not match a sibling directory)
- [x] 1.3 Add `listFiles`, `writeFiles`, `removeFiles` to `GitPort` (`packages/contracts/src/ports/git/port.ts`) with a shared path check `isWorkingPath` in `packages/contracts/src/ports/git/parts/working-paths.ts`, and implement them in `InMemoryGit` (`packages/contracts/src/ports/git/fake.ts`) so the `InMemoryGit` contract run passes
- [x] 1.4 Implement `listFiles` (`git ls-files --cached --others --exclude-standard -z`, keep paths present on disk), `writeFiles` and `removeFiles` in `packages/repo-git/src/git-cli/git-cli.ts` with the same path check, `:(literal)` pathspec and symlink rules (list links, remove links not targets, refuse writes through a symlinked ancestor; tested in `packages/repo-git/test/git-cli.test.ts`); the `GitCli` contract run (`packages/repo-git/test/git-cli.contract.test.ts`) and the full `bun test` pass

## 2. RepoWorkspace directory commit

Blocked by: 1

- [ ] 2.1 Tests in `packages/repo-git/src/workspace/repo-workspace.test.ts` for every scenario of "Directory commit in a change worktree" and "Directory commit refusals" on `InMemoryGit`, a CRLF/no-trailing-newline re-commit that is unchanged, and a serialisation test with a slowed git proxy asserting at most one in-flight git call per clone during concurrent `commitDirectory` and `mergeUnit`
- [ ] 2.2 Extract the change worktree lookup of `WorktreeLifecycle` into a shared `findWorktree` helper (`packages/repo-git/src/workspace/find-worktree.ts`) and export `changeBranch` from `packages/repo-git/src/index.ts`
- [ ] 2.3 Implement `RepoWorkspace.commitDirectory(ref, { dir, files, message })` returning `string | null` in a new `packages/repo-git/src/workspace/directory-commit.ts`, run through `Operation` as `repo.commitDirectory` in the clone queue; files use `WorkingFile` from `@livespec/contracts`

## 3. SpecsExport service

Blocked by: 2

- [ ] 3.1 Tests in `packages/repo-git/src/specs-export/specs-export.test.ts` on `InMemoryGit`, `InMemoryEventBus`, `ManualClock`, `SequentialIdGenerator` and recording logger/tracer for: export renders the change's docs, commit message and parent, refusals, unchanged export, event after commit, export before push (unchanged still pushes, failed export pushes nothing), cancellation, observability
- [ ] 3.2 Implement `SpecsExport` (`export`, `exportAndPush`), `SpecsSource`, `SpecsWorkspace`, `SpecsExportTarget`, `SpecsExportErrorCode` under `packages/repo-git/src/specs-export/`; export them from `packages/repo-git/src/index.ts`
- [ ] 3.3 Boundary test that `@livespec/repo-git` neither depends on nor imports `@livespec/durable-docs` (`packages/repo-git/src/specs-export/boundary.test.ts`, same pattern as `workspace/boundary.test.ts`)

## 4. Real-git acceptance

Blocked by: 3

- [ ] 4.1 Add to `packages/repo-git/test/acceptance.e2e.test.ts` (authenticated HTTP server): application identity on the export commit, pull request diff shows the spec changes, unchanged docs still push, dirty and untracked files refused, excluded files do not block, token never logged on export and push

## 5. Composition binding

Blocked by: 3

- [ ] 5.1 Add `SpecsExportToken` in `apps/web/src/lib/server/composition/tokens.ts`, bind it as a singleton in `wire.ts` from `DurableDocsToken`, `RepoWorkspaceToken`, `EventBusToken`, ids, clock, logger, tracer; test in `tests/web/composition/wire.test.ts` that it resolves to the same instance twice
- [ ] 5.2 Run `bun run check` green
