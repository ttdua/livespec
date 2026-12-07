## 1. GitPort branch deletion, exclude dedup and readExcludes hook

Blocked by: none

- [x] 1.1 Extend `describeGitContract` in `packages/contracts/src/testing/git.ts`:
  - add the required hook `readExcludes(repoDir)` to `GitSubject`;
  - add the scenarios "Exclude patterns are not repeated", "Unmerged branch is deleted" and "Checked-out or unknown branch is not deleted" (domain-contracts delta). They fail first.
- [x] 1.2 Add `deleteBranch(repoDir, branch)` to `GitPort` in `packages/contracts/src/ports/git/port.ts`, with a doc comment.
- [x] 1.3 Change `InMemoryGit` in `packages/contracts/src/ports/git/fake.ts`:
  - implement `deleteBranch`;
  - make `addExcludes` skip patterns already listed;
  - add the control hook `readExcludes`;
  - wire the hook in `packages/contracts/src/ports/git/fake.test.ts`.

## 2. Package scaffold and git CLI adapter

Blocked by: 1

- [x] 2.1 Create `packages/repo-git` (`@livespec/repo-git`) from `packages/sample`:
  - the exports `.` and `./testing`, and a README;
  - the dependency `@livespec/contracts: workspace:*`;
  - run `bun install`.
- [x] 2.2 Add `CommandRunner` (`src/git-cli/runner.ts`):
  - the Bun.spawn runner with timeout and kill, `LC_ALL=C`, `GIT_TERMINAL_PROMPT=0`, an extra `env` option;
  - a recording runner in `./testing`.
- [x] 2.3 Add the credential environment builder (`src/git-cli/credentials.ts`): a one-shot helper through `GIT_CONFIG_COUNT`, and token redaction in messages. Unit tests first.
- [x] 2.4 Add the stderr → `GitErrorCode` mapper (`src/git-cli/errors.ts`), with a test table for each pattern in design D3. Add the porcelain parsers (`src/git-cli/parse.ts`) and exclude-file I/O (`src/git-cli/exclude-file.ts`), each with unit tests.
- [x] 2.5 Implement `GitCli` (`src/git-cli/git-cli.ts`) to pass `describeGitContract` with `file://` bare remotes in a temporary directory (`test/git-cli.contract.test.ts`). Isolate it with `GIT_CONFIG_GLOBAL=/dev/null` and `GIT_CONFIG_NOSYSTEM=1`.
  - `deleteBranch` pre-checks refs and the worktree list instead of reading stderr.
  - Paths are normalised with `realpath` on the nearest existing ancestor.
  - The base environment empties `GIT_ASKPASS` and `SSH_ASKPASS`.
  - A memoised `git --version` check refuses anything below 2.32.
- [x] 2.6 Test that no argument recorded during a clone with a token contains the token. Also test that a failed clone leaves no directory, and that a merge after a conflict still works.

## 3. Authenticated smart-HTTP test server

Blocked by: 2

- [x] 3.1 Add `test/support/http-git-server.ts`:
  - `Bun.serve` on `127.0.0.1:0`, with Basic auth that answers 401 when the credentials are missing or wrong;
  - `git http-backend` as CGI over bare repositories in a temporary directory, passing `HTTP_CONTENT_ENCODING` and `HTTP_GIT_PROTOCOL`, streaming the request body, and mapping the CGI `Status:` header;
  - helpers to seed a repository and to read its branches.
- [x] 3.2 Add the adapter tests against the server: an authenticated clone stores the URL without a token, and no file under `.git` contains it; a wrong token gives `unauthorized` with a redacted message; a fetch without credentials gives `unauthorized` and does not hang.

## 4. RepoWorkspace service on InMemoryGit

Blocked by: 1, 2

- [ ] 4.1 Add the naming rules (`src/workspace/names.ts`):
  - owner and repository, change and unit names, allowed URL schemes, URLs with credentials;
  - the `livespec/` push branch rule;
  - clone, worktree and branch paths;
  - origin URL equivalence.

  Write table tests first.
- [ ] 4.2 Add the per-clone serial queue (`src/workspace/serial.ts`), with a concurrency test. Add the `Operation` runner (`src/workspace/operation.ts`): queue, span and outcome log, keyed by the clone path for every operation. Add the `RepoWorkspace` facade over `ProjectClones`, `WorktreeLifecycle` and `Integration` (design D5).
- [ ] 4.3 Add `ProjectClones` (`openProject`): clone or reuse, `origin-mismatch`, a non-empty folder gives `exists`, the push guard and the `.worktrees/` exclude. Spans and logs as in design D8.
- [ ] 4.4 Add `WorktreeLifecycle.openChange` and `openUnit`: the reopen and orphan-branch rules, and a missing change gives `not-found`.
- [ ] 4.5 Add `WorktreeLifecycle.mergeUnit`: the fixed message, `conflict` with paths logged at `warn`, a dirty unit or change gives `dirty`.
- [ ] 4.6 Add `WorktreeLifecycle.removeUnit` and `removeChange`: all-or-nothing dirty check, `force`, repeatable, branches deleted.
- [ ] 4.7 Add `Integration.fastForwardMain` and `push`, and `ProjectClones.excludeSkillLinks`:
  - `fastForwardMain`: fetch then fast-forward; another branch gives `failed`; failures logged at `error`;
  - `push`: `push-refused` for any branch outside the push rule; the URL is `remote.origin.url`;
  - `excludeSkillLinks`: patterns are not repeated.
- [ ] 4.8 Add the import-boundary test (`src/workspace` must not import `src/git-cli`) and the "token never logged" test with recording logger and tracer fakes.

## 5. End-to-end acceptance with real git

Blocked by: 3, 4

- [ ] 5.1 Add `test/acceptance.e2e.test.ts`, running `RepoWorkspace` + `GitCli` against the HTTP server:
  - a plain `git push` from a change worktree fails with `disabled` and the remote is unchanged;
  - the application push succeeds and `pushurl` is kept;
  - a diverged push gives `rejected`;
  - a unit merge conflict is reported and the change worktree stays clean;
  - after a remote merge, `fastForwardMain` moves `main` and a new change starts from it;
  - the main clone stays clean while worktrees are open, and the exclude is restored on reuse;
  - a plain non-empty folder gives `exists`;
  - skill links stay out of status in a worktree;
  - the main clone on another branch gives `failed`, and a dirty main clone gives `dirty`;
  - concurrent unit opens succeed;
  - a wrong token leaves no clone;
  - a projects root behind a symlink still reopens the existing worktrees.

## 6. Composition root binding

Blocked by: 4

- [ ] 6.1 Add `GitToken` and `RepoWorkspaceToken` to `apps/web/src/lib/server/composition/tokens.ts`. Add `git` to `AppAdapters` and bind it in `wireApp`, with `RepoWorkspace` as a singleton.
- [ ] 6.2 Create `new GitCli()` in `composeApp`. Add `@livespec/repo-git` to the devDependencies of `apps/web/package.json` and the root `package.json`, then run `bun install`.
- [ ] 6.3 Extend `tests/web/composition/wire.test.ts`: `RepoWorkspaceToken` resolves to one instance built from the bound `InMemoryGit`. Update the existing `wireApp` calls.
- [ ] 6.4 Run `bun run check` and fix any failures.
