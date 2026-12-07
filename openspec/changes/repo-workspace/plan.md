# repo-workspace Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`specs/repo-workspace/spec.md`, `specs/domain-contracts/spec.md`) and `design.md`.

**Goal:** Main clones, change and unit worktrees, unit merge, cleanup, main clone fast-forward, push guard and guarded push, built on `GitPort` with a real git CLI adapter.

**Architecture:** `@livespec/repo-git` holds a `RepoWorkspace` service that depends only on `GitPort`, `Logger` and `Tracer`, and a `GitCli` adapter that runs the system `git` through an injectable `CommandRunner`. `GitPort` gains `deleteBranch`. The composition root binds both. The service is unit-tested on `InMemoryGit`; the adapter passes `describeGitContract`; the acceptance criteria run with real git against a local smart-HTTP server with Basic auth.

**Tech Stack:** Bun 1.4 (`Bun.spawn`, `Bun.serve`, `bun:test`), TypeScript 6 strict, git ≥ 2.32 with `git http-backend`.

## Global Constraints

- Bun only; exact versions; no new third-party dependency.
- English for code, docs and commits. Follow `coding-standards` and `ddd-standards`. TDD: the failing test comes first.
- `packages/repo-git/src/workspace/**` MUST NOT import `packages/repo-git/src/git-cli/**`, and no package imports `@livespec/di`. The existing `tests/repo/di-guard.test.ts` enforces the latter.
- Push guard value: `disabled://agents-cannot-push`. Worktree folder: `.worktrees/`. Change branch: `livespec/<change>`. Unit branch: `livespec/<change>--<unit>`. Unit merge message: `Merge unit <change>--<unit>`.
- Names: `^[a-z0-9]+(-[a-z0-9]+)*$`, at most 41 characters per part. Owner and repository: `^[A-Za-z0-9][A-Za-z0-9._-]*$`, not ending in `.git`.
- Tokens never appear in argv, in a stored URL, in `.git/*`, in error messages, log fields or span attributes.
- Every git test isolates config: `GIT_CONFIG_GLOBAL=/dev/null`, `GIT_CONFIG_NOSYSTEM=1`. It runs in `mkdtemp` directories that are resolved with `realpath` and removed afterwards.

## Review Focus

1. **Concurrent operations on one clone race on git's ref locks.** Opening units `a`, `b` and `c` at once must all succeed. The queue is unit-tested in Task 4, Step 2; real git proves it in Task 5, because the fake is effectively synchronous.
2. **A plain folder at the clone path from a previous failed clone.** It must give `exists` with the contents untouched, and a failed clone must leave no clone directory behind. Covered by Task 2, Step 6, Task 3, Step 2, and Task 5.
3. **Branch names used as refspecs.** `livespec/x:main`, `livespec/../main` and `livespec/x main` must all give `push-refused`. Covered by Task 4, Step 1.
4. **A merge interrupted by a conflict leaves `MERGE_HEAD` behind.** The change worktree must be clean, and a later merge must work. Covered by Task 2, Step 7 (standalone test) and Task 5.
5. **Waiting for a password prompt.** A missing or wrong token must return `unauthorized` quickly. Covered by Task 3, Step 2.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `GitPort.deleteBranch` | modified (`packages/contracts/src/ports/git/port.ts`) | `deleteBranch(repoDir: string, branch: string): G<void>`. It force-deletes a local branch. A branch checked out in a worktree gives `failed`; an unknown branch gives `not-found`. | yes |
| `GitPort.addExcludes` | modified (behaviour) | Same signature. A pattern already listed is not appended again. | yes |
| `GitSubject.readExcludes` | modified (`packages/contracts/src/testing/git.ts`) | `readExcludes(repoDir: string): Promise<readonly string[]>`. Required; returns the non-empty, non-comment lines of the exclude file. | yes |
| `InMemoryGit.readExcludes` | new (control hook) | `readExcludes(repoDir: string): Promise<readonly string[]>` | yes |
| `CommandRunner` | new (`packages/repo-git/src/git-cli/runner.ts`) | `type CommandResult = { readonly code: number \| null; readonly stdout: string; readonly stderr: string; readonly timedOut: boolean }` and `type CommandRunner = (args: readonly string[], opts: { readonly cwd?: string; readonly env: Readonly<Record<string, string>>; readonly timeoutMs: number }) => Promise<CommandResult>`. `args` excludes the leading `git`. | yes |
| `bunCommandRunner` | new | `const bunCommandRunner: CommandRunner`. It spawns `git` through `Bun.spawn` and kills it on timeout. The child env is `PATH`, `HOME`, `TMPDIR` and `LANG` from `process.env`, plus `LC_ALL=C`, `GIT_TERMINAL_PROMPT=0` and `opts.env` (allow-list, final review fix I3). | yes |
| `GitCliOptions` / `GitCli` | new (`packages/repo-git/src/git-cli/git-cli.ts`) | `type GitCliOptions = { readonly runner?: CommandRunner; readonly env?: Readonly<Record<string, string>>; readonly localTimeoutMs?: number /* 60_000 */; readonly networkTimeoutMs?: number /* 600_000 */ }` and `class GitCli implements GitPort { constructor(opts?: GitCliOptions) }` | yes |
| `credentialEnv` | new (`packages/repo-git/src/git-cli/credentials.ts`) | `credentialEnv(auth: GitAuth): Record<string, string>` returns the `GIT_CONFIG_COUNT=4` entries of design D2 (the helper reset, the helper, `core.hooksPath=/dev/null`, and an empty `core.fsmonitor`, the last two from final review fix I1) plus `LIVESPEC_GIT_USERNAME` and `LIVESPEC_GIT_TOKEN`. Also `redact(text: string, auth?: GitAuth): string`. | internal |
| `git-cli` helper modules | new, internal (deviation recorded in Task 2) | `args.ts` (`plainArgs`: refuses caller values starting with `-`), `exec.ts` (base env, memoised version check, redacted failures), `paths.ts` (`canonicalPath`), `repo.ts` (`repositoryRoot`). Reason: they keep `git-cli.ts` to one responsibility. `readCommit` reads trailers with `%(trailers:only,unfold)` instead of `interpret-trailers`, using one process per call. | internal |
| `mapGitError` | new (`packages/repo-git/src/git-cli/errors.ts`) | `mapGitError(stderr: string, fallback?: GitErrorCode): GitErrorCode`. Patterns as in design D3, matched case-insensitively. | internal |
| `RepoWorkspaceErrorCode` | new (`packages/repo-git/src/workspace/errors.ts`) | `GitErrorCode \| "invalid-name" \| "origin-mismatch" \| "push-refused"` | yes |
| `RepoRef` | new | `type RepoRef = { readonly root: string; readonly owner: string; readonly repo: string }`. The clone path is `${root}/${owner}/${repo}`. | yes |
| `ProjectClone` | new | `type ProjectClone = { readonly path: string; readonly head: string; readonly reused: boolean }` | yes |
| `refs.ts` | new, internal (deviation recorded in Task 4) | `RepoRef`, `ChangeRef`, `UnitRef` and `ProjectClone` live in `packages/repo-git/src/workspace/refs.ts`, so collaborators import the types without importing each other. | internal |
| `ChangeRef` / `UnitRef` | new | `type ChangeRef = RepoRef & { readonly change: string }` and `type UnitRef = ChangeRef & { readonly unit: string }` | yes |
| `RepoWorkspaceDeps` | new | `{ readonly git: GitPort; readonly logger: Logger; readonly tracer: Tracer; readonly schemes?: readonly string[] /* default ["https:"] */ }` | yes |
| `RepoWorkspace` | new (`packages/repo-git/src/workspace/repo-workspace.ts`) | Facade over three collaborators, which are internal and not exported: `ProjectClones` (`project-clones.ts`), `WorktreeLifecycle` (`worktree-lifecycle.ts`) and `Integration` (`integration.ts`). They share one `Operation` runner (`operation.ts`): `run<T>(name: string, key: string, attrs: SpanAttributes, fn: () => Async<T, RepoWorkspaceErrorCode>): Async<T, RepoWorkspaceErrorCode>`, which wraps the queue, the span and the outcome log. `constructor(deps: RepoWorkspaceDeps)`. Each method returns `Async<…, RepoWorkspaceErrorCode>`:<br>`openProject(ref: RepoRef, opts: { url: string; auth?: GitAuth }): Async<ProjectClone>`<br>`openChange(ref: ChangeRef, opts: { from: string }): Async<WorktreeInfo>`<br>`openUnit(ref: UnitRef): Async<WorktreeInfo>`<br>`mergeUnit(ref: UnitRef): Async<MergeOutcome>`<br>`removeUnit(ref: UnitRef, opts?: { force?: boolean }): Async<void>`<br>`removeChange(ref: ChangeRef, opts?: { force?: boolean }): Async<void>`<br>`fastForwardMain(ref: RepoRef, opts: { branch: string; auth?: GitAuth }): Async<string>`<br>`push(ref: RepoRef, opts: { branch: string; auth?: GitAuth }): Async<void>`. It pushes from the main clone, since branches are shared by all its worktrees.<br>`excludeSkillLinks(ref: RepoRef, patterns: readonly string[]): Async<void>` | yes |
| `@livespec/repo-git` exports | new | `.` → `RepoWorkspace`, `GitCli`, `bunCommandRunner` and the types above. `./testing` → `recordingCommandRunner(inner?: CommandRunner): CommandRunner & { readonly calls: { args: readonly string[]; env: Readonly<Record<string, string>> }[] }`. | yes |
| `GitToken` / `RepoWorkspaceToken` | new (`apps/web/src/lib/server/composition/tokens.ts`) | `token<GitPort>("Git")` and `token<RepoWorkspace>("RepoWorkspace")` | yes |
| `AppAdapters.git` | modified (`wire.ts`) | `git: GitPort` | yes |

---

## Task 1: GitPort branch deletion, exclude dedup and readExcludes hook — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/testing/git.ts`, `packages/contracts/src/ports/git/port.ts`, `packages/contracts/src/ports/git/fake.ts`, `packages/contracts/src/ports/git/fake.test.ts`

**Interfaces:** Produces `GitPort.deleteBranch`, the deduplicating `addExcludes`, `GitSubject.readExcludes` and `InMemoryGit.readExcludes` (see Contracts).

- [ ] **Step 1: Write failing contract tests in `describeGitContract`.**
  - `"exclude patterns are not repeated"`: call `addExcludes(clone, [".pi/skills/"])` twice, then expect `(await s.readExcludes(clone)).filter(p => p === ".pi/skills/")` to have length 1.
  - `"unmerged branch is deleted"`: `branchOff(s, clone, "x", "livespec/x")`, `commitFile`, `removeWorktree(clone, wt)`, `must(deleteBranch(clone, "livespec/x"))`, then expect `codeOf(resolveRef(clone, "livespec/x"))` to be `"not-found"`.
  - `"checked-out or unknown branch is not deleted"`: `deleteBranch(clone, "livespec/x")` while the worktree is open gives `"failed"` and the branch still resolves; `deleteBranch(clone, "nope")` gives `"not-found"`.
- [ ] **Step 2: Add `readExcludes` to `GitSubject`.** Wire it in `fake.test.ts` as `(dir) => git.readExcludes(dir)`. Run `bun test packages/contracts/src/ports/git`. Expected: FAIL on a missing method and a duplicate.
- [ ] **Step 3: Add `deleteBranch` to `GitPort`.** Doc comment: "Force-delete a local branch; refuses a branch checked out in a worktree."
- [ ] **Step 4: Implement in `InMemoryGit`.**
  - `deleteBranch`: check `repo.branches`, and refuse when any `repo.worktrees` entry has that `branch`.
  - `addExcludes`: skip patterns already present.
  - `readExcludes`: a control hook returning a copy of `repo.excludes`.
- [ ] **Step 5: Run the tests.** Run `bun test packages/contracts`. Expected: PASS, including the existing fake tests and `tests/repo/contracts-*.test.ts` (`bun test tests/repo`).
- [ ] **Step 6: Commit.** `feat(contracts): GitPort.deleteBranch and idempotent excludes`

---

## Task 2: Package scaffold and git CLI adapter — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5, 2.6
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Create: `packages/repo-git/package.json`, `packages/repo-git/README.md`, `packages/repo-git/src/index.ts`, `packages/repo-git/src/testing.ts`
- Create: `packages/repo-git/src/git-cli/{runner,credentials,errors,parse,exclude-file,git-cli}.ts` and `*.test.ts` next to each
- Create: `packages/repo-git/test/support/temp.ts` (mkdtemp + realpath + cleanup, isolated git env, `file://` bare remote seeding), `packages/repo-git/test/git-cli.contract.test.ts`
- Modify: `bun.lock`

**Interfaces:**
- Consumes `GitPort`, `GitAuth`, `GitErrorCode` and `describeGitContract` from `@livespec/contracts`.
- Produces `CommandRunner`, `bunCommandRunner`, `recordingCommandRunner`, `GitCli` and `GitCliOptions`.

- [ ] **Step 1: Scaffold the package.**
  - `package.json` with name `@livespec/repo-git`, `"license": "SEE LICENSE IN LICENSE.md"`, exports `.` → `./src/index.ts` and `./testing` → `./src/testing.ts`, and dependencies `{"@livespec/contracts": "workspace:*"}`.
  - The README says what the package provides and that it needs `git` ≥ 2.32 on `PATH`.
  - Run `bun install`, then `bun test tests/repo`. Expected: PASS (license and workspace invariants).
- [ ] **Step 2: Test and implement the runner.**
  - Test `runner.test.ts`: `bunCommandRunner(["--version"], { env: {}, timeoutMs: 5000 })` gives `code` 0 and `stdout` starting with `git version`.
  - Test: `bunCommandRunner(["hash-object","--stdin"], …)` with a 1 ms timeout and an unclosed stdin gives `timedOut: true`.
  - Implement with `Bun.spawn(["git", ...args], { cwd, env: { ...process.env, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", ...env }, stdin: "ignore" | "pipe" })`. A timer calls `proc.kill()`.
  - Implement `recordingCommandRunner` in `src/testing.ts`.
- [ ] **Step 3: Test and implement `credentials.ts`.**
  - `credentialEnv({ username: "u", token: "t0k" })` equals `{ GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_0: "credential.helper", GIT_CONFIG_VALUE_0: "", GIT_CONFIG_KEY_1: "credential.helper", GIT_CONFIG_VALUE_1: '!f() { echo "username=$LIVESPEC_GIT_USERNAME"; echo "password=$LIVESPEC_GIT_TOKEN"; }; f', LIVESPEC_GIT_USERNAME: "u", LIVESPEC_GIT_TOKEN: "t0k" }`.
  - `redact("x t0k y", auth)` gives `"x *** y"`, and `redact(s, undefined)` gives `s`.
- [ ] **Step 4: Test and implement `errors.ts`.** Table test, stderr → code:
  - `"fatal: a branch named 'x' already exists"` → `exists`
  - `"fatal: destination path 'd' already exists and is not an empty directory."` → `exists`
  - `"fatal: not a git repository"` → `not-found`
  - `"fatal: invalid reference: x"` → `not-found`
  - `"fatal: Authentication failed for 'http://…'"` → `unauthorized`
  - `"The requested URL returned error: 401"` → `unauthorized`
  - `"could not read Username for 'http://…': terminal prompts disabled"` → `unauthorized`
  - `" ! [rejected] x -> x (non-fast-forward)"` → `rejected`
  - anything else → the fallback, `failed` by default.
- [ ] **Step 5: Write the contract test file.**
  - `test/git-cli.contract.test.ts` calls `describeGitContract("GitCli", setup)`.
  - `setup` creates a temporary dir, a bare repository `remote.git` seeded with `README.md` on `main`, and `remoteUrl = "file://" + path`.
  - `git = new GitCli({ env: isolatedGitEnv(home) })`, where `isolatedGitEnv` sets `GIT_CONFIG_GLOBAL=/dev/null`, `GIT_CONFIG_NOSYSTEM=1`, `HOME`, `GIT_AUTHOR_NAME`/`EMAIL` and `GIT_COMMITTER_NAME`/`EMAIL`.
  - `writeFile` and `readFile` use `Bun.write` and `Bun.file`; `readExcludes` reads `$(git rev-parse --git-common-dir)/info/exclude`.
  - `auth` is undefined, because `file://` takes no credentials; credentials are covered in Task 3.
  - Run it. Expected: FAIL (`GitCli` is missing).
- [ ] **Step 6: Implement `GitCli` method by method until the suite passes.** Commands:
  - `clone`: `clone --origin origin -- <url> <dir>`, network timeout, `credentialEnv` when auth is given. On failure, remove `<dir>` if this call created it.
  - `getConfig`: `config --local --get <key>`. Exit code 1 gives `ok(null)`.
  - `setConfig`: `config --local <key> <value>`.
  - `addExcludes`: read and append `<common-dir>/info/exclude`, skipping existing lines.
  - `fetch`: `fetch --prune origin`.
  - `addWorktree`: `worktree add -b <branch> <path> <from>`.
  - `listWorktrees`: parse `worktree list --porcelain`.
  - `removeWorktree`: check dirty first, then `worktree remove [--force] <path>`. The main worktree gives `failed`.
  - `deleteBranch`: first `rev-parse --verify --quiet refs/heads/<b>` (missing gives `not-found`), then `listWorktrees` (checked out gives `failed`), then `branch -D -- <branch>`. Do not rely on stderr wording.
  - `status`: `rev-parse HEAD` plus `status --porcelain=v1 -z --branch --untracked-files=all`, so `changed` lists files like the fake.
  - Paths: normalise `dir` and every listed worktree path with `realpath` of the nearest existing ancestor plus the remaining segments, so a root behind a symlink compares equal and paths that do not exist yet still work. `RepoWorkspace` never compares absolute paths. It finds a change or unit worktree in `listWorktrees` by its branch (`livespec/<change>[--<unit>]`) and checks that the path ends with `/.worktrees/<change>[--<unit>]`, so it needs no filesystem access and stays port-only. `<common-dir>` comes from `rev-parse --git-common-dir`, resolved against `dir`; create `info/` if it is missing.
  - Exit code 1 with empty stderr maps to `not-found` for `resolveRef` and to `ok(null)` for `getConfig`.
  - The base environment also sets `GIT_ASKPASS=` and `SSH_ASKPASS=` (empty), so no user helper prompts.
  - Version check: one memoised in-flight promise runs `git --version` on first use, and its result, including a failure, is cached. Below 2.32, every call returns `failed` with `git 2.32 or later is required`.
  - Keep parsing (`worktree list --porcelain`, `status -z`, `log` + trailers) in `git-cli/parse.ts` and exclude-file I/O in `git-cli/exclude-file.ts`, each with unit tests.
  - `commitAll`: `add -A`, then `commit -m <msg>` with each trailer as `--trailer key: value`.
  - `readCommit`: `log -1 --format=%H%x00%P%x00%B <ref>`, then split the trailer block with `interpret-trailers --parse`.
  - `resolveRef`: `rev-parse --verify --quiet <ref>^{commit}`.
  - `isAncestor`: `merge-base --is-ancestor` (0 → true, 1 → false).
  - `merge`: as in design D3, `--no-ff`; on conflict read `diff --name-only --diff-filter=U`, then `merge --abort`.
  - `fastForward`: `merge --ff-only <ref>`; a "Not possible to fast-forward" or "diverging" stderr gives `not-fast-forward`.
  - `push`: `push <url> refs/heads/<b>:refs/heads/<b>` with `credentialEnv`.
  - Repository check: `rev-parse --show-toplevel` must equal `dir`, otherwise `not-found`.
  - Every error message passes through `redact`.

  Run `bun test packages/repo-git`. Expected: PASS for all 20 contract tests.
- [ ] **Step 7: Add the extra adapter tests in `git-cli.test.ts`.**
  - `"token is not in the process arguments"`: a recording runner, `clone(remoteUrl, dir, { username: "u", token: "secret-token" })`, then expect `runner.calls.flatMap(c => c.args).join(" ")` not to contain `"secret-token"`.
  - `"merge after a conflict still works"`: a standalone test that builds a conflict and asserts `conflict`, then shows a non-conflicting merge in the same worktree succeeds (Review Focus 4).
  - `"failed clone leaves no directory"`: cloning a `file://` URL that does not exist returns an error, and `existsSync(dir)` is false.
- [ ] **Step 8: Run the checks.** Run `bun run typecheck && bun run lint && bun test packages/repo-git`. Expected: PASS.
- [ ] **Step 9: Commit.** `feat(repo-git): git CLI adapter of GitPort`

---

## Task 3: Authenticated smart-HTTP test server — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:**
- Create: `packages/repo-git/test/support/http-git-server.ts`, `packages/repo-git/test/git-cli.http.test.ts`

**Interfaces:**
- Produces `startGitServer(opts: { root: string; username: string; token: string }): Promise<{ url(repo: string): string; seed(repo: string, files: Record<string, string>): Promise<void>; branchHead(repo: string, branch: string): Promise<string | null>; addCommit(repo: string, branch: string, files: Record<string, string>): Promise<string>; stop(): Promise<void> }>`.
- `url("acme/app")` returns `http://127.0.0.1:<port>/acme/app.git`.

- [ ] **Step 1: Implement the server.**
  - `Bun.serve({ hostname: "127.0.0.1", port: 0 })`.
  - Without the matching `Authorization: Basic base64(u:t)`, answer `401` with `WWW-Authenticate: Basic realm="git"`.
  - Otherwise spawn `git http-backend` with `GIT_PROJECT_ROOT=root`, `GIT_HTTP_EXPORT_ALL=1`, `REMOTE_USER=u`, `PATH_INFO`, `QUERY_STRING`, `REQUEST_METHOD`, `CONTENT_TYPE`, `HTTP_CONTENT_ENCODING` (git gzips upload-pack POSTs) and `HTTP_GIT_PROTOCOL`. Pass `CONTENT_LENGTH` only when the request has it.
  - Stream the request body into stdin and close it, which handles chunked requests.
  - Parse the CGI headers from stdout; a `Status:` header becomes the HTTP status (default 200).
  - Bare repositories are created with `http.receivepack=true`.
  - `seed` and `addCommit` work through a scratch clone over `file://`.
- [ ] **Step 2: Write the adapter tests.** Write them before Step 1's handler body; with the handler stubbed to 404, the two success tests fail (red) and the two refusal tests may pass.
  - `"stored origin holds no token"`: clone `url("acme/app")` with the token, then expect `getConfig(clone, "remote.origin.url")` to equal the URL, and a recursive read of `<clone>/.git` not to contain the token.
  - `"wrong token is unauthorized"`: the code is `unauthorized`, the message does not contain the wrong token, and `existsSync(dir)` is false.
  - `"no prompt without credentials"`: `fetch(clone)` without auth gives `unauthorized` within the test's 20 s timeout.
  - `"push with token over HTTP"`: `branchHead` equals the pushed sha.
- [ ] **Step 3: Run the tests.** Run `bun test packages/repo-git/test/git-cli.http.test.ts`. Expected: PASS.
- [ ] **Step 4: Commit.** `test(repo-git): authenticated smart-HTTP git server`

---

## Task 4: RepoWorkspace service on InMemoryGit — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8
**Difficulty:** Hard
**Blocked by:** Task 1, Task 2. Task 2 is needed for the package scaffold. Ordering-wise the service only needs Task 1, but both tasks write to `packages/repo-git/package.json` and `src/index.ts`.

**Files:**
- Create: `packages/repo-git/src/workspace/{names,serial,errors,operation,project-clones,worktree-lifecycle,integration,repo-workspace}.ts`, with `names.test.ts`, `serial.test.ts`, `repo-workspace.test.ts` and `boundary.test.ts` in the same folder
- Create: `packages/repo-git/test/support/recording.ts` (recording `Logger` and `Tracer` that capture messages, fields, span names and attributes)
- Modify: `packages/repo-git/src/index.ts`

**Interfaces:**
- Consumes `GitPort.deleteBranch`, `InMemoryGit` and `readExcludes` from Task 1.
- Produces `RepoWorkspace`, `RepoRef`, `ChangeRef`, `UnitRef`, `ProjectClone`, `RepoWorkspaceDeps` and `RepoWorkspaceErrorCode`.

- [ ] **Step 1: Test `names.ts` first.**
  - `isName`:
    - valid: `add-login` and a 41-character name;
    - invalid: `Add_Login`, `add--login`, a 42-character name and `""`.
  - `isOwnerOrRepo`:
    - valid: `acme` and `app.js`;
    - invalid: `..`, `a/b`, `app.git` and `.x`.
  - `checkUrl(url, schemes)`: `https://host/acme/app.git` is ok; a URL with user info, `ssh://…` and `file://…` give `invalid-name`.
  - `sameRepository`: `https://u:t@Host/acme/app.git/` and `https://host/acme/app` are the same; `…/acme/other` is not.
  - `isPushBranch`:
    - accepted: `livespec/add-login` and `livespec/add-login--form`;
    - refused: `main`, `livespec/x:main`, `livespec/../main`, `livespec/x main` and `livespec/a--b--c`.
  - Paths: `clonePath` gives `${root}/${owner}/${repo}`; `changePath` gives `${clone}/.worktrees/${change}`; `unitPath` gives `${clone}/.worktrees/${change}--${unit}`.
  - Then implement.
- [ ] **Step 2: Test and implement `serial.ts`.** `createSerialQueue().run(key, fn)`: two calls with the same key never overlap (check with a counter of active calls); calls with different keys interleave.
- [ ] **Step 3: Set up `repo-workspace.test.ts` and `operation.ts`.**
  - A helper builds `git.createRemote("https://h/acme/app", { "README.md": "x" }, AUTH)` and `ws = new RepoWorkspace({ git, logger, tracer, schemes: ["https:"] })`.
  - Implement `Operation.run`:
    - validation happens before it;
    - it runs `queue.run(key, …)` inside `tracer.span("repo.<name>", …, attrs)`;
    - it logs `info` on success and `debug` with `{ code }` on an error result;
    - warn and error logs come from the callers named below.
  - The key is always the clone path, so change and unit operations of one clone serialise together.
- [ ] **Step 4: Implement red/green per behaviour group, in this order.** For each group, write that group's tests (one per scenario mapped to `repo-workspace.test.ts` in Scenario → test, named after it), run them (FAIL), implement, and run them again (PASS).
  - `RepoWorkspace` delegates to `ProjectClones`, `WorktreeLifecycle` and `Integration`; none of them holds state other than its deps.
  - `openProject`:
    - When the clone path is listed by `git.status`, read `remote.origin.url`; `sameRepository` decides reuse, otherwise `origin-mismatch`.
    - Otherwise `git.clone`.
    - Then `setConfig("remote.origin.pushurl", "disabled://agents-cannot-push")` and `addExcludes([".worktrees/"])`.
  - `openChange`: when `listWorktrees` has the path on the expected branch, return it; when the branch resolves or the path is taken, `exists`; otherwise `addWorktree({ path, branch, from })`.
  - `openUnit`: the same, with `from: "livespec/<change>"`; a missing change worktree gives `not-found`.
  - `mergeUnit`: `status` of the unit and the change, `dirty` if either is unclean; then `merge(changePath, unitBranch, { message: "Merge unit <change>--<unit>" })`; a conflict logs `warn` with `{ change, unit, paths }`.
  - `removeUnit` and `removeChange`:
    - collect the targets (for `removeChange`, every worktree whose path starts with `${clone}/.worktrees/${change}--`, plus the change worktree);
    - without `force`, check `status` of every target and return `dirty` if any is unclean;
    - then `removeWorktree(force: true)` and `deleteBranch` for each target, treating `not-found` as success.
  - `fastForwardMain`: `fetch`, then `status` (the branch must equal `opts.branch`, otherwise `failed`), then `fastForward(clone, "origin/<branch>")`; an error logs `error` with `{ owner, repo, code }`.
  - `push`: `isPushBranch` (otherwise `push-refused`), then `url = getConfig("remote.origin.url")`, then `git.push(clone, { url, branch, auth })`.
  - `excludeSkillLinks`: `addExcludes(clone, patterns)`.
  - Log fields never include `auth` or a URL that carries user info.
- [ ] **Step 5: Run the whole workspace suite.** Run `bun test packages/repo-git/src/workspace`. Expected: PASS.
- [ ] **Step 6: Write `boundary.test.ts`.** Glob `src/workspace/**/*.ts`, then expect no import specifier to contain `git-cli`.
- [ ] **Step 7: Write the token tests.**
  - `"token never logged"`: clone and push with token `secret-token` on the fake, using the recording logger and tracer, then expect `JSON.stringify(recorded)` not to contain `secret-token`.
  - `"failed fast-forward is logged"`.
  - `"conflict is logged"`.
- [ ] **Step 8: Export and check.** Export from `src/index.ts`, then run `bun run typecheck && bun run lint && bun test packages/repo-git`. Expected: PASS.
- [ ] **Step 9: Commit.** `feat(repo-git): RepoWorkspace service`

---

## Task 5: End-to-end acceptance with real git — implements 5

**Covers:** 5.1
**Difficulty:** Normal
**Blocked by:** Task 3, Task 4

**Files:**
- Create: `packages/repo-git/test/acceptance.e2e.test.ts`

**Interfaces:**
- Consumes `startGitServer` (Task 3), `RepoWorkspace` (Task 4), `GitCli` and `isolatedGitEnv` (Task 2).
- `RepoWorkspace` is built with `schemes: ["http:"]` and `root = <tmp>/ls_projects`.

- [ ] **Step 1: Write the tests, one per real-git scenario** (names in Scenario → test).
  - `"plain push fails with the disabled URL"`: open the project and change `add-login`, commit a file, then `Bun.spawnSync(["git","push","origin","HEAD"], { cwd: changePath, env: isolated })`. Expect a non-zero `exitCode`, stderr containing `disabled`, and `server.branchHead("acme/app","livespec/add-login")` to be `null`.
  - `"application push succeeds despite the guard"`: `ws.push(ref, { branch: "livespec/add-login", auth })` is ok; the remote head equals the local head; `pushurl` is unchanged.
  - `"diverged push is rejected"`: `server.addCommit("acme/app","livespec/add-login",…)` after a first push, then a local commit and a push give `rejected`, and the remote head is unchanged.
  - `"conflict is reported, not resolved"`: units `a` and `b` both write `x.ts`; merge `a`, then merge `b`. The second gives `conflict` with paths `["x.ts"]`, the change head is unchanged, and the status is clean.
  - `"main clone follows the remote after a merge"`: `server.addCommit("acme/app","main",…)`, then `fastForwardMain` returns that sha, and the next `openChange` head equals it.
  - `"main clone on another branch"`: `Bun.spawnSync(["git","checkout","-b","tmp"], { cwd: clone })`, then `fastForwardMain(ref, { branch: "main" })` gives `failed`, and `main` and `tmp` resolve to their earlier shas.
  - `"dirty main clone is refused"`: modify `README.md` in the main clone, then `fastForwardMain` gives `dirty` and the head is unchanged.
  - `"symlinked projects root reopens worktrees"`: build the root as a symlink to a temporary directory, open the project and a change, and open the change again; the second call returns the same worktree, not `exists`.
  - `"concurrent unit opens succeed"`: `Promise.all` of `openUnit` for `a`, `b` and `c` on real git, then all are ok and `listWorktrees` has three unit paths.
  - `"main clone stays clean with open worktrees"`, `"exclude is restored on reuse"`, `"plain folder is refused"`, `"skill links stay out of status"`, `"stored origin holds no token"` (through the service), `"wrong token leaves no clone"` (the clone path does not exist afterwards) and `"guard is set on clone and reuse"`.
- [ ] **Step 2: Run the tests.** Run `bun test packages/repo-git/test/acceptance.e2e.test.ts`. Expected: PASS. Fix the service or the adapter if a real-git difference shows up; the contract suite must stay green.
- [ ] **Step 3: Commit.** `test(repo-git): acceptance with real git over authenticated HTTP`

---

## Task 6: Composition root binding — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4
**Difficulty:** Easy
**Blocked by:** Task 4

**Files:**
- Modify: `apps/web/src/lib/server/composition/tokens.ts`, `wire.ts`, `compose.ts`
- Modify: `apps/web/package.json`, root `package.json`, `bun.lock`
- Modify: `tests/web/composition/wire.test.ts`

**Interfaces:** Consumes `RepoWorkspace` and `GitCli`. Produces `GitToken`, `RepoWorkspaceToken` and `AppAdapters.git`.

- [ ] **Step 1: Write the failing test.** In `wire.test.ts`, test `"repo workspace resolves once from the bound git"`: `wireApp({ …, git: new InMemoryGit() })`, then `app.resolve(RepoWorkspaceToken)` is the same object as a second resolve and is an instance of `RepoWorkspace`; `app.resolve(GitToken)` is the passed fake. Add `git` to the existing `wireApp` calls.
- [ ] **Step 2: Run it.** Run `bun test tests/web/composition`. Expected: FAIL.
- [ ] **Step 3: Implement the binding.**
  - Add the two tokens.
  - In `wireApp`, add `.bind(GitToken, value(a.git))` and `.bind(RepoWorkspaceToken, singleton((r) => new RepoWorkspace({ git: r.resolve(GitToken), logger: r.resolve(LoggerToken), tracer: r.resolve(TracerToken) })))`.
  - In `composeApp`, pass `git: new GitCli()`.
  - Add `"@livespec/repo-git": "workspace:*"` to the devDependencies of `apps/web` and the root, then run `bun install`.
- [ ] **Step 4: Run the full gate.** Run `bun run check`. Expected: every step passes (typecheck, lint, format:check, test, build).
- [ ] **Step 5: Commit.** `feat(web): bind GitPort and RepoWorkspace in the composition root`

---

## Scenario → test

**specs/repo-workspace/spec.md**
- Service is built from ports → `repo-workspace.test.ts` › "service is built from ports" (full flow on `InMemoryGit`)
- Service does not import the adapter → `boundary.test.ts` › "workspace does not import git-cli"
- Clone path from owner and repository → `repo-workspace.test.ts` › "clone path from owner and repository"
- Path escape is refused → `names.test.ts` › isOwnerOrRepo table; `repo-workspace.test.ts` › "path escape is refused"
- Stored origin holds no token → `git-cli.http.test.ts` › "stored origin holds no token"; `acceptance.e2e.test.ts` › same name
- URL with credentials is refused → `repo-workspace.test.ts` › "url with credentials is refused"
- Scheme outside the allowed set is refused → `repo-workspace.test.ts` › "scheme outside the allowed set is refused"
- Wrong token is unauthorized → `git-cli.http.test.ts` › "wrong token is unauthorized"; `acceptance.e2e.test.ts` › "wrong token leaves no clone"
- Same origin is reused → `repo-workspace.test.ts` › "same origin is reused"
- Different origin is refused → `repo-workspace.test.ts` › "different origin is refused"
- Plain folder is refused → `acceptance.e2e.test.ts` › "plain folder is refused"
- Main clone stays clean with open worktrees → `acceptance.e2e.test.ts` › same name
- Exclude is restored on reuse → `acceptance.e2e.test.ts` › same name
- Guard is set on clone and reuse → `repo-workspace.test.ts` and `acceptance.e2e.test.ts` › "guard is set on clone and reuse"
- Plain push fails with the disabled URL → `acceptance.e2e.test.ts` › same name
- Invalid unit name → `repo-workspace.test.ts` › "invalid unit name"
- New change worktree → `repo-workspace.test.ts` › "new change worktree"
- Reopening returns the existing worktree → `repo-workspace.test.ts` › "reopening returns the existing worktree"
- Invalid change name → `names.test.ts` › isName table; `repo-workspace.test.ts` › "invalid change name"
- Orphan change branch is refused → `repo-workspace.test.ts` › "orphan change branch is refused"
- Unit branches from the change → `repo-workspace.test.ts` › "unit branches from the change"
- Unit of an unknown change → `repo-workspace.test.ts` › "unit of an unknown change"
- Clean unit merge → `repo-workspace.test.ts` › "clean unit merge"
- Conflict is reported, not resolved → `repo-workspace.test.ts` and `acceptance.e2e.test.ts` › same name
- Dirty unit is refused → `repo-workspace.test.ts` › "dirty unit is refused"
- Unit cleanup → `repo-workspace.test.ts` › "unit cleanup"
- Change cleanup removes its units → `repo-workspace.test.ts` › "change cleanup removes its units"
- Dirty cleanup needs force → `repo-workspace.test.ts` › "dirty cleanup needs force"
- Dirty unit blocks change cleanup → `repo-workspace.test.ts` › "dirty unit blocks change cleanup"
- Cleanup is repeatable → `repo-workspace.test.ts` › "cleanup is repeatable"
- Main clone follows the remote after a merge → `repo-workspace.test.ts` and `acceptance.e2e.test.ts` › same name
- Diverged main clone is refused → `repo-workspace.test.ts` › "diverged main clone is refused"
- Dirty main clone is refused → `acceptance.e2e.test.ts` › "dirty main clone is refused"
- Main clone on another branch → `acceptance.e2e.test.ts` › "main clone on another branch" (`GitPort` has no checkout, so the fake cannot set this up)
- Application push succeeds despite the guard → `acceptance.e2e.test.ts` › same name
- Integration branch cannot be pushed → `names.test.ts` › isPushBranch table; `repo-workspace.test.ts` › "integration branch cannot be pushed"
- Diverged push is rejected → `acceptance.e2e.test.ts` › same name
- Skill links stay out of status → `acceptance.e2e.test.ts` › same name
- Excludes are not duplicated → `repo-workspace.test.ts` › "excludes are not duplicated" (via `readExcludes`)
- Adapter passes the contract suite → `git-cli.contract.test.ts` › `describeGitContract("GitCli")`
- Token is not in the process arguments → `git-cli.test.ts` › same name
- No prompt without credentials → `git-cli.http.test.ts` › same name
- Planted hook does not see the token → `git-cli.test.ts` › "planted hooks and fsmonitor do not run with a token"
- Rewritten origin is refused → `repo-workspace.test.ts` › "a rewritten origin is refused before any credentialed call"
- Concurrent unit opens succeed → `acceptance.e2e.test.ts` › same name; `serial.test.ts` for the queue
- Conflict is logged → `repo-workspace.test.ts` › "conflict is logged"
- Failed fast-forward is logged → `repo-workspace.test.ts` › same name
- Token never logged → `repo-workspace.test.ts` › same name
- Workspace resolves from the app container → `tests/web/composition/wire.test.ts` › "repo workspace resolves once from the bound git"

**specs/domain-contracts/spec.md** (*GitPort repositories and worktrees*, each run for both `InMemoryGit` and `GitCli`)
- Clone checks out the default branch, Config value round-trips, Exclude patterns are kept, Fetch sees new remote commits, Worktree on a new branch, Existing branch or path is refused, Removing a dirty worktree needs force → the existing `describeGitContract` tests of the same names
- Exclude patterns are not repeated → `describeGitContract` › "exclude patterns are not repeated"
- Unmerged branch is deleted → `describeGitContract` › "unmerged branch is deleted"
- Checked-out or unknown branch is not deleted → `describeGitContract` › "checked-out or unknown branch is not deleted"
