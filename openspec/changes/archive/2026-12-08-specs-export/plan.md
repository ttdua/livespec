# Specs Export Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`specs-export`, `domain-contracts`, `repo-workspace`) and `design.md`.

**Goal:** Before every push of a change branch, the application renders the change's durable docs into `specs/`, commits them as `docs(specs): export <change>` when anything changed, and publishes `specs.exported`.

**Architecture:** `GitPort` gains working-file operations; `RepoWorkspace.commitDirectory` replaces one directory of a change worktree and commits it inside the per-clone queue; `SpecsExport` (in `@livespec/repo-git`) composes a render source (structurally `DurableDocs`), `commitDirectory`, the guarded push and an after-commit event publish.

**Tech Stack:** TypeScript, Bun (`bun test`), `@livespec/contracts` ports and fakes, system `git` via `GitCli`.

## Global Constraints

- Bun only; exact versions; no new dependency; no DB migration.
- `@livespec/repo-git` depends only on `@livespec/contracts`; it MUST NOT import `@livespec/durable-docs` or `apps/web`.
- `workspace/` MUST NOT import `git-cli/` (existing boundary test).
- Export commit message is exactly `docs(specs): export <change>`; event type is exactly `specs.exported`, payload `{ changeId, sha }`.
- Application identity is the composition root's `APP_GIT_IDENTITY` (`livespec <livespec@localhost>`); no code in this change sets an identity.
- No credential in any log field or span attribute.
- Follow `coding-standards` and `ddd-standards`; TDD (failing test first); `bun run check` green at the end.

## Review Focus

- Nested rendered paths (`specs/decisions/0001-x.md`) whose parent directory does not exist yet → `writeFiles` creates it (Task 1 contract test "written files are listed and committed" uses `specs/b/c.md`).
- Removing the last file of a nested directory with the git CLI leaves an empty directory → git ignores it; listing must not report directories (Task 1: `listFiles` returns files only).
- File content with CRLF or without a trailing newline written by an agent under `specs/` → the export rewrites bytes exactly; comparison is by git status, not by string trimming (Task 2 test "CRLF content re-commits unchanged").
- A rendered path with a leading `./` or a doubled `/` → `invalid-name` from `commitDirectory` (Task 2 path check uses `isWorkingPath`, which rejects `.` and empty segments).
- Concurrent `exportAndPush` and `mergeUnit` on the same clone → serialised by the clone queue (Task 2 runs `commitDirectory` through `Operation` and tests it concurrently with `mergeUnit`).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `EventPayloads["specs.exported"]` | new | `{ readonly changeId: ChangeId; readonly sha: string }`; appended last to `EVENT_TYPES` (24 types) | yes |
| `WorkingFile` | new | `type WorkingFile = { readonly path: string; readonly content: string }` in `packages/contracts/src/ports/git/port.ts`, exported from the root entry | yes |
| `GitPort.listFiles` | new | `listFiles(dir: string, prefix: string): G<readonly string[]>` — `prefix` must end with `/` (else `failed`); files and symlinks in the working tree under it (tracked or untracked, not excluded), sorted by code point | yes |
| `GitPort.writeFiles` | new | `writeFiles(dir: string, files: readonly WorkingFile[]): G<void>` — creates parents, replaces content; `failed` when an existing ancestor directory is a symlink | yes |
| `GitPort.removeFiles` | new | `removeFiles(dir: string, paths: readonly string[]): G<void>` — missing paths succeed; a symlink is removed, never its target | yes |
| `isWorkingPath` | new | `isWorkingPath(path: string): boolean` in `packages/contracts/src/ports/git/parts/working-paths.ts`, root export — true iff non-empty, not starting with `/`, every `/`-segment non-empty and not `.` or `..` | yes |
| `isWorkingPrefix`, `compareCodePoints` | new (internal addition, Task 1 fix round 1) | `isWorkingPrefix(prefix: string): boolean` (ends with `/` and `isWorkingPath` of the rest); `compareCodePoints(a: string, b: string): number`; both in `parts/working-paths.ts`, root export. Reason: remove duplicated logic between `InMemoryGit` and `GitCli` | no |
| `changeBranch` | modified (now exported) | `changeBranch(change: string): string` → `livespec/<change>`, exported from `@livespec/repo-git` | yes |
| `findWorktree` | new (internal) | `findWorktree(git: GitPort, clone: string, target: { path: string; branch: string }): Async<WorktreeInfo \| null, GitErrorCode>` in `packages/repo-git/src/workspace/find-worktree.ts` — the suffix-and-branch match moved out of `WorktreeLifecycle#find` | no |
| `RepoWorkspace.commitDirectory` | new | `commitDirectory(ref: ChangeRef, opts: { readonly dir: string; readonly files: readonly WorkingFile[]; readonly message: string }): Async<string \| null, RepoWorkspaceErrorCode>` | yes |
| `SpecsSource` | new | `type SpecsSource = { render(projectId: ProjectId, changeId: ChangeId): Promise<readonly WorkingFile[]> }` | yes |
| `SpecsWorkspace` | new | `type SpecsWorkspace = Pick<RepoWorkspace, "commitDirectory" \| "push">` | yes |
| `SpecsExportTarget` | new | `{ readonly projectId: ProjectId; readonly changeId: ChangeId; readonly repo: ChangeRef }` | yes |
| `SpecsExportErrorCode` | new | `RepoWorkspaceErrorCode \| "aborted"`; an `aborted` error raised after the export commit carries `details: { exported: string }` | yes |
| `SpecsExportDeps` | new | `{ readonly source: SpecsSource; readonly workspace: SpecsWorkspace; readonly bus: EventBus; readonly ids: IdGenerator; readonly clock: Clock; readonly logger: Logger; readonly tracer: Tracer }` | yes |
| `SpecsExport` | new | `class SpecsExport { constructor(deps: SpecsExportDeps); export(t: SpecsExportTarget, opts?: { readonly signal?: AbortSignal }): Async<string \| null, SpecsExportErrorCode>; exportAndPush(t: SpecsExportTarget, opts: { readonly auth?: GitAuth; readonly signal?: AbortSignal }): Async<{ readonly exported: string \| null }, SpecsExportErrorCode> }` | yes |
| `SpecsExportToken` | new | `token<SpecsExport>("SpecsExport")` in `apps/web/src/lib/server/composition/tokens.ts` | no |

---

## Task 1: GitPort working files and `specs.exported` — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/events/catalog.ts`, `packages/contracts/src/events/catalog.test.ts`
- Modify: `packages/contracts/src/ports/git/port.ts`, `packages/contracts/src/ports/git/fake.ts`, `packages/contracts/src/index.ts` (add `export * from "./ports/git/parts/working-paths.ts";`; `WorkingFile` is already covered by `export * from "./ports/git/port.ts"`)
- Modify: `packages/repo-git/src/git-cli/git-cli.ts`
- Create: `packages/repo-git/src/git-cli/working-files.ts`, `packages/repo-git/src/git-cli/working-files.test.ts`
- Modify: `packages/repo-git/test/git-cli.test.ts` (symlink test)
- Test: `packages/repo-git/test/git-cli.contract.test.ts` (unchanged; runs the new contract tests)
- Create: `packages/contracts/src/ports/git/parts/working-paths.ts`, `packages/contracts/src/ports/git/parts/working-paths.test.ts`
- Modify: `packages/contracts/src/testing/git.ts`

**Interfaces:**
- Produces: `WorkingFile`, `GitPort.listFiles|writeFiles|removeFiles`, `isWorkingPath(path: string): boolean` (exported from the root entry for adapters), `specs.exported`.

- [ ] **Step 1:** In `catalog.test.ts`, rename the test to "lists the 24 types…", append `"specs.exported"` to the expected list, size 24, and add `"specs.exported": { changeId: CHANGE, sha: "abc" }` to `samples` (use the file's existing change id constant). Run `bun test packages/contracts/src/events/catalog.test.ts` → FAIL (type/list mismatch).
- [ ] **Step 2:** Add `"specs.exported": { readonly changeId: ChangeId; readonly sha: string }` to `EventPayloads` and `"specs.exported": true` last in the type map in `catalog.ts`. Re-run → PASS. Run `bun run typecheck` → fix any exhaustive switch over event types that now misses the case.
- [ ] **Step 3:** Write `working-paths.test.ts`: `isWorkingPath` accepts `specs/a.md`, `specs/b/c.md`; rejects `""`, `/tmp/x.md`, `../x.md`, `specs/../x`, `specs//a.md`, `./specs/a.md`, `specs/.`. Run → FAIL.
- [ ] **Step 4:** Implement `isWorkingPath` in `working-paths.ts` (split on `/`, every segment non-empty and not `.`/`..`, no leading `/`). Run → PASS.
- [ ] **Step 5:** In `describeGitContract`, add five tests (names = scenario names): "written files are listed and committed" (write `specs/a.md`, `specs/b/c.md` via `git.writeFiles` on a `branchOff` worktree; `listFiles(wt, "specs/")` equals `["specs/a.md", "specs/b/c.md"]`; `commitAll`; `readFile` of both returns the content); "untracked files are listed" (`s.writeFile(wt, "specs/x.md", "x")`; listing contains it); "removed file leaves the next commit" (commit `specs/a.md`, `removeFiles(wt, ["specs/a.md", "specs/none.md"])` ok, `commitAll`, `readFile(wt, "specs/a.md")` null and status clean); "path escape is refused" (`writeFiles` with `../x.md`, `removeFiles` with `/tmp/x.md`, `listFiles` with prefix `specs` → `failed`; status before equals status after); "prefix does not match a sibling directory" (`specs/a.md`, `specs-old/b.md` → listing of `specs/` is `["specs/a.md"]`). Run `bun test packages/contracts/src/ports/git/fake.test.ts` → FAIL (methods missing).
- [ ] **Step 6:** Add `WorkingFile` and the three methods to `GitPort` with doc comments. Implement in `InMemoryGit`: validate every path with `isWorkingPath` first, and a listing prefix as "ends with `/` and `isWorkingPath(prefix.slice(0, -1))`" (any invalid → `fail("failed", …)`, no change); `listFiles` → prefix must end with `/`, then keys of `wt.files` starting with `prefix`, not excluded (`isExcluded(path, repo.excludes)` from `working-tree.ts`), sorted with code-point compare; `writeFiles` → `wt.files.set`; `removeFiles` → `wt.files.delete`. Run → PASS.
- [ ] **Step 7:** Run `bun test packages/repo-git/test/git-cli.contract.test.ts` after adding the methods to `GitPort` → `GitCli` fails to type-check / the five working-file contract tests fail.
- [ ] **Step 8:** Write `working-files.test.ts` for the pure helper `parseLsFiles(out: string): string[]` (NUL-separated, drops empty, dedupes, code-point sorted). Run → FAIL; implement in `packages/repo-git/src/git-cli/working-files.ts` → PASS.
- [ ] **Step 9:** Implement in `git-cli.ts` (class stays thin, helpers in `working-files.ts`); all three validate paths and the prefix exactly as `InMemoryGit` does (Step 6) before any command. `listFiles`: `repositoryRoot`, then `ls-files --cached --others --exclude-standard -z -- :(literal)<prefix>`, `parseLsFiles`, keep paths that `lstat` finds as a file or symlink (a tracked file deleted on disk is not listed). `writeFiles`: for each target, `lstat` every existing ancestor directory below the root → a symlink gives `failed` before anything is written; then `mkdir(dirname, { recursive: true })` and `Bun.write`. `removeFiles`: `rm(join(root, path), { force: true })` (does not follow links). First add to `packages/repo-git/test/git-cli.test.ts` the test "symlinked directory is not written through" (commit a symlink `specs/link -> ..` with the system git; `writeFiles` of `specs/link/x.md` → `failed`, no `x.md` in the worktree root; `listFiles("specs/")` contains `specs/link`; `removeFiles(["specs/link"])` leaves the root intact) and watch it fail. Paths are joined to the worktree root from `repositoryRoot(dir)`.
- [ ] **Step 10:** Run `bun run typecheck && bun test` (whole repo: other packages consume the event catalog and `GitPort`) → PASS. Commit: `feat(contracts): add GitPort working files and specs.exported event`.

---

## Task 2: RepoWorkspace directory commit — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Create: `packages/repo-git/src/workspace/directory-commit.ts`, `packages/repo-git/src/workspace/find-worktree.ts`
- Modify: `packages/repo-git/src/workspace/repo-workspace.ts`, `packages/repo-git/src/workspace/worktree-lifecycle.ts`, `packages/repo-git/src/workspace/repo-workspace.test.ts`, `packages/repo-git/src/index.ts`

**Interfaces:**
- Consumes: `GitPort.listFiles|writeFiles|removeFiles|status|commitAll|listWorktrees`, `Operation`, `changePath`, `changeBranch`, `clonePath`, `isName`.
- Produces: `RepoWorkspace.commitDirectory` (see Contracts).

- [ ] **Step 1:** Add `describe("commitDirectory")` to `repo-workspace.test.ts` with one test per scenario of "Directory commit in a change worktree" and "Directory commit refusals" (names = scenario names), using `opened()` + `openChange` and `git.writeFile`/`commitAll` to seed. Key assertions: returned sha equals `status(changePath).head`; `readCommit(head).message` equals the given message and `parents` = `[previousHead]`; second identical call returns `null` and head unchanged; dirty `src/a.ts` → `dirty`, `readFile(specs/…)` unchanged; untracked `notes.txt` → `dirty`; `src/a.ts` file, `specs//a.md`, duplicate `specs/a.md`, or `../specs` dir → `invalid-name`; unknown change → `not-found`; `../specs` on unknown change → `invalid-name`; uncommitted `specs/x.md` with empty files → `null`, file gone, clean. Add "CRLF content re-commits unchanged" (files `[{ path: "specs/a.md", content: "a\r\nb" }]` committed twice → second `null`). Add "directory commit is serialised with unit merges": wrap `InMemoryGit` in a test proxy whose every method awaits `setTimeout(0)` and counts in-flight calls; seed unit `form` with a commit; start `commitDirectory` and `mergeUnit` together; both succeed and the peak in-flight count is 1. Run → FAIL.
- [ ] **Step 2:** Move `WorktreeLifecycle#find` into `findWorktree` in `find-worktree.ts` unchanged and call it from `WorktreeLifecycle`; export `changeBranch` from `src/index.ts`. Run `bun test packages/repo-git` → still PASS (pure refactor).
- [ ] **Step 3:** Implement `class DirectoryCommit` in `directory-commit.ts` with `run(ref, opts)`: validate name (`isName`), `isWorkingPath(dir)`, every `file.path` starting with `${dir}/` and passing `isWorkingPath`, no duplicate paths → else `invalidName`; then `op.run("commitDirectory", clonePath(ref), attrs, …)`: `findWorktree(git, clonePath(ref), { path: changePath(ref), branch: changeBranch(ref.change) })` → `not-found` if null; use the returned `info.path` for every later call; `status` → any `changed` path not starting with `${dir}/` → `dirty`; `listFiles(info.path, dir + "/")` → `removeFiles` of listed paths not in `files`; `writeFiles(files)`; `status` → no changed path → `ok(null)`; `commitAll({ message })` → `ok(sha)`. Keep `run` short: validation, dirty check and sync are separate private functions. Wire it in `RepoWorkspace` as `commitDirectory`.
- [ ] **Step 4:** Run `bun test packages/repo-git/src` → PASS (boundary test included). Commit: `feat(repo-git): add commitDirectory to RepoWorkspace`.

---

## Task 3: SpecsExport service — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:**
- Create: `packages/repo-git/src/specs-export/specs-export.ts`, `packages/repo-git/src/specs-export/errors.ts`, `packages/repo-git/src/specs-export/event.ts`, `packages/repo-git/src/specs-export/specs-export.test.ts`, `packages/repo-git/src/specs-export/boundary.test.ts`
- Modify: `packages/repo-git/src/index.ts`

**Interfaces:**
- Consumes: `RepoWorkspace.commitDirectory|push`, `publishAfterCommit` (`@livespec/contracts/app`), `EventBus`, `IdGenerator`, `Clock`, `Logger`, `Tracer`.
- Produces: `SpecsExport`, `SpecsSource`, `SpecsWorkspace`, `SpecsExportTarget`, `SpecsExportErrorCode`, `SpecsExportDeps` (see Contracts).

- [ ] **Step 1:** Write `specs-export.test.ts`. Harness: `InMemoryGit` remote `https://h/acme/app` with `README.md`, `RepoWorkspace` opened with change `add-login`, `InMemoryEventBus`, `ManualClock(new Date("2026-12-08T00:00:00Z"))`, `SequentialIdGenerator`, recording logger/tracer from `test/support/recording.ts`, and a mutable fake source `{ files: WorkingFile[]; calls: number; render() }`. Target `{ projectId: "project-1", changeId: "change-1", repo: { root: "/p", owner: "acme", repo: "app", change: "add-login" } }`. Write the tests in four slices, each red then green before the next (Step 2 grows with them): (a) export and commit, refusals, unchanged; (b) event; (c) push; (d) cancellation and observability. One test per scenario of `specs-export/spec.md` except the two real-git ones (identity, PR diff) and the composition one: service runs on fakes; delta appears; stale and agent-written files removed; files outside specs untouched; commit message `docs(specs): export add-login` and parent; dirty (modified and untracked) refused with no event; excluded files do not block (`ws.excludeSkillLinks`); rendered file outside specs → `invalid-name`; re-export → `null`, one event total; empty rendering clears specs; empty rendering of empty folder → `null`; event carries `id` `event-1`, `occurredAt` the clock time, `projectId`, payload; handler failure → sha returned + one `warn`; unchanged docs still push (remote branch = code commit: `git.clone(URL, "/check")`, `fetch`, `resolveRef("/check", "origin/livespec/add-login")`; absent → `not-found`); failed export pushes nothing; aborted before start (`calls` 0); aborted after render (source aborts the controller inside `render`); aborted before push (a `SpecsWorkspace` wrapper aborts the controller when `commitDirectory` returns; result `details.exported` equals the sha; remote branch absent); token never logged (`secret-token`, spans `specs.exportAndPush` and `specs.export` present). Run → FAIL.
- [ ] **Step 2:** Implement `errors.ts` (`SpecsExportErrorCode`, `aborted()` → `domainError("aborted", "export aborted")`), `event.ts` (`specsExported(ids, clock, target, sha): EventOf<"specs.exported">`), and `SpecsExport` in `specs-export.ts`: `export` = span `specs.export` { signal check → `source.render` → signal check → `workspace.commitDirectory(repo, { dir: "specs", files, message: \`docs(specs): export ${repo.change}\` })` → on sha: `publishAfterCommit(bus, [event], logger)` (from `@livespec/contracts/app`) + `info("specs.exported", { change, sha })`; on null: `debug("specs.export unchanged", { change })` }; `exportAndPush` = span `specs.exportAndPush` { `export` → error passes through → signal check → `workspace.push(repo, { branch: changeBranch(repo.change), auth })`; an abort here returns `aborted` with `details: { exported }` → `{ exported }` }. Span attributes and log fields carry only owner, repo, change and sha.
- [ ] **Step 3:** Run `bun test packages/repo-git/src/specs-export` → PASS.
- [ ] **Step 4:** Write `boundary.test.ts`: `packages/repo-git/package.json` has no `@livespec/durable-docs` in any dependency field, and no file under `packages/repo-git/src` or `packages/repo-git/test` imports it (reuse the `IMPORT` regex of `workspace/boundary.test.ts`). Run → PASS (it guards; confirm it fails by temporarily adding an import, then remove).
- [ ] **Step 5:** Export the new names from `packages/repo-git/src/index.ts`. `bun run typecheck && bun run lint` → clean. Commit: `feat(repo-git): add SpecsExport service`.

---

## Task 4: Real-git acceptance — implements 4

**Covers:** 4.1
**Difficulty:** Normal
**Blocked by:** Task 3

**Files:**
- Modify: `packages/repo-git/test/acceptance.e2e.test.ts`

**Interfaces:**
- Consumes: `GitCli`, `RepoWorkspace`, `SpecsExport`, test HTTP git server (`server.branchHead`, `server.seed`), `isolatedGitEnv`, `gitSync`.

- [ ] **Step 1:** Add `describe("SpecsExport with real git")` reusing the file's `beforeEach` setup. Build a separate `RepoWorkspace` and `SpecsExport` (recording logger/tracer) with a `GitCli` whose env is `{ ...isolatedGitEnv(home), GIT_AUTHOR_NAME: "livespec", GIT_AUTHOR_EMAIL: "livespec@localhost", GIT_COMMITTER_NAME: "livespec", GIT_COMMITTER_EMAIL: "livespec@localhost" }` (overrides come after the spread, because `isolatedGitEnv` already sets an author), an `InMemoryEventBus`, fixed clock, sequential ids. Tests (names = scenario names): "application identity on the export commit" (`git log -1 --format=%an <%ae>|%cn <%ce>` = `livespec <livespec@localhost>|livespec <livespec@localhost>`); "pull request diff shows the spec changes" (source returns `specs/rate-limit/spec.md` with `### Requirement: Per-IP cap`; `exportAndPush` with auth; `server.branchHead` equals the export sha; in a fresh clone, `git diff origin/main origin/livespec/<change> -- specs/` contains `Per-IP cap`); "unchanged docs still push" (export, code commit via `commit()`, `exportAndPush` → `exported` null, remote head = code commit); "dirty change worktree is refused" (modified tracked file, then untracked `notes.txt` → `dirty`); "excluded files do not block the export"; "token never logged on export and push" (recording logger/tracer, token absent from all entries). Run `bun test packages/repo-git/test/acceptance.e2e.test.ts` → PASS (these tests guard behaviour already built in Tasks 1–3; to confirm each assertion bites, temporarily change the export message or identity env and see the matching test fail, then revert).
- [ ] **Step 2:** Commit: `test(repo-git): real-git acceptance for SpecsExport`.

---

## Task 5: Composition binding — implements 5

**Covers:** 5.1, 5.2
**Difficulty:** Easy
**Blocked by:** Task 3

**Files:**
- Modify: `apps/web/src/lib/server/composition/tokens.ts`, `apps/web/src/lib/server/composition/wire.ts`, `tests/web/composition/wire.test.ts`

**Interfaces:**
- Consumes: `SpecsExport`, `DurableDocsToken`, `RepoWorkspaceToken`, `EventBusToken`, `IdGeneratorToken`, `ClockToken`, `LoggerToken`, `TracerToken`.
- Produces: `SpecsExportToken`.

- [ ] **Step 1:** In `wire.test.ts`, next to the `RepoWorkspaceToken` test, add "export resolves from the app container": resolve `SpecsExportToken` twice → `toBeInstanceOf(SpecsExport)` and same instance. Run `bun test tests/web/composition/wire.test.ts` → FAIL.
- [ ] **Step 2:** Add `export const SpecsExportToken = token<SpecsExport>("SpecsExport");` and bind it in `wire.ts` with `singleton((r) => new SpecsExport({ source: r.resolve(DurableDocsToken), workspace: r.resolve(RepoWorkspaceToken), bus: r.resolve(EventBusToken), ids: r.resolve(IdGeneratorToken), clock: r.resolve(ClockToken), logger: r.resolve(LoggerToken), tracer: r.resolve(TracerToken) }))`. `DurableDocs.render` returns `RenderedFile[]` which is assignable to `WorkingFile[]`; if not, fix the type, do not cast. Run → PASS.
- [ ] **Step 3:** Run `bun run check` → green (typecheck, lint, format, test, build). Commit: `feat(web): bind SpecsExport in the composition root`.

---

## Scenario → test

**specs-export**
- Service runs on fakes → `specs-export.test.ts` "service runs on fakes"
- No dependency on durable docs → `specs-export/boundary.test.ts`
- Delta appears in the export → `specs-export.test.ts` "delta appears in the export"
- Stale and agent-written files are removed → `specs-export.test.ts` same name
- Files outside specs are untouched → `specs-export.test.ts` same name
- Empty rendering clears specs → `specs-export.test.ts` same name
- Export commit message and parent → `specs-export.test.ts` same name
- Application identity on the export commit → `acceptance.e2e.test.ts` same name
- Dirty change worktree is refused → `specs-export.test.ts` and `acceptance.e2e.test.ts` same name
- Excluded files do not block the export → `specs-export.test.ts` and `acceptance.e2e.test.ts` same name
- Rendered file outside specs is refused → `specs-export.test.ts` same name
- Re-export without delta changes → `specs-export.test.ts` same name
- Empty rendering of an empty specs folder → `specs-export.test.ts` same name
- Event carries the commit → `specs-export.test.ts` same name
- Handler failure does not fail the export → `specs-export.test.ts` same name
- Pull request diff shows the spec changes → `acceptance.e2e.test.ts` same name
- Unchanged docs still push → `specs-export.test.ts` and `acceptance.e2e.test.ts` same name
- Failed export pushes nothing → `specs-export.test.ts` same name
- Aborted before start → `specs-export.test.ts` same name
- Aborted after render → `specs-export.test.ts` same name
- Aborted before push → `specs-export.test.ts` same name
- Token never logged on export and push → `specs-export.test.ts` and `acceptance.e2e.test.ts` same name
- Export resolves from the app container → `tests/web/composition/wire.test.ts` "export resolves from the app container"

**domain-contracts**
- Catalog is closed and complete → `catalog.test.ts` "lists the 24 types in catalog order without duplicates"
- Payloads carry their subjects → `catalog.test.ts` samples (type-checked) and existing payload test
- Handlers switch exhaustively → existing `catalog.test.ts` `@ts-expect-error` exhaustiveness check
- Workflow outcome events → existing `catalog.test.ts` "workflow outcome events"
- Written files are listed and committed → `describeGitContract` same name (InMemoryGit and GitCli)
- Untracked files are listed → `describeGitContract` same name
- Removed file leaves the next commit → `describeGitContract` same name
- Path escape is refused → `describeGitContract` same name, plus `working-paths.test.ts`
- Prefix does not match a sibling directory → `describeGitContract` same name
- Symlinked directory is not written through → `packages/repo-git/test/git-cli.test.ts` same name

**repo-workspace**
- Directory replaced and committed → `repo-workspace.test.ts` same name
- Same files make no commit → `repo-workspace.test.ts` same name
- Uncommitted edits inside the directory are replaced → `repo-workspace.test.ts` same name
- Dirty outside the directory is refused → `repo-workspace.test.ts` same name
- File outside the directory is refused → `repo-workspace.test.ts` same name
- Unknown change → `repo-workspace.test.ts` same name
- Invalid directory wins over unknown change → `repo-workspace.test.ts` same name
- Untracked file outside the directory is dirty → `repo-workspace.test.ts` same name
