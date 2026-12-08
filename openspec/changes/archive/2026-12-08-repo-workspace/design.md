## Context

`@livespec/contracts` (domain-contracts) defines `GitPort`, the `InMemoryGit` fake and `describeGitContract`. No adapter runs real git yet. The composition root (`apps/web/src/lib/server/composition/`) binds adapters by token and builds them from `AppConfig`. The brainstorm fixed scope and naming. This document records how the pieces are built.

## Goals / Non-Goals

**Goals:**
- A `RepoWorkspace` service, tested against `InMemoryGit`, that holds the path, branch, guard and reuse rules.
- A `GitCli` adapter that passes `describeGitContract` and keeps credentials out of `.git/config`, argv and logs.
- End-to-end tests with real git over a local smart-HTTP server with Basic auth, covering the four acceptance criteria.

**Non-Goals:**
- Choosing the projects root or reading tokens (project-settings #19, forge-accounts #31).
- Calling the operations from the change lifecycle, units, Verify or ship (later changes).
- Deleting remote branches, PRs or squash merges (forge, ship-and-merge #46).
- Persisting anything in SQLite.

## Decisions

### D1. One package `@livespec/repo-git` holds the service and the adapter
`packages/repo-git/src/workspace/` holds the service and its naming rules. `packages/repo-git/src/git-cli/` holds the adapter. The package depends on `@livespec/contracts` only. The capability map assigns both to the `repo-git` module, and the adapter has no other consumer that would justify a separate package. The service imports only the port type, never the adapter, so the domain/infrastructure split is enforced by imports. A test checks that `src/workspace/` imports nothing from `src/git-cli/`.

### D2. Credentials through a one-shot credential helper in the environment
For every networked call (`clone`, `fetch`, `push`) that has `GitAuth`, the adapter sets `GIT_CONFIG_COUNT=2`:
- `credential.helper` = empty, which resets helpers from user or system config;
- `credential.helper` = `!f() { echo "username=$LIVESPEC_GIT_USERNAME"; echo "password=$LIVESPEC_GIT_TOKEN"; }; f`

It passes the values in `LIVESPEC_GIT_USERNAME` and `LIVESPEC_GIT_TOKEN` and sets `GIT_TERMINAL_PROMPT=0` always.

Worktrees share `.git/config` and `.git/hooks` with the main clone, so an agent could plant a hook or a filesystem monitor that would run during the application's credentialed command and read the token from its environment. Credentialed commands therefore add `core.hooksPath=/dev/null` and `core.fsmonitor=` through the same `GIT_CONFIG_*` entries, and push passes `--no-verify`. The service also re-checks `remote.origin.url` against the clone URL rules before any credentialed fetch or push, so a rewritten origin never receives the token.

The child environment is an allow-list (`PATH`, `HOME`, `TMPDIR`, `LANG`, plus the explicit `env` option), not the whole parent environment. Merges get a fixed committer identity from the composition root, so hosts without `user.name` still work. A failed merge is always aborted, conflict or not.

Why: the token never appears in argv (visible in `ps`), in the stored URL or in any config file, and git only answers the server's 401 challenge. Alternatives were a URL with `user:token@`, which git stores on clone and shows in errors, and `http.extraHeader` in `-c`, which is visible in argv.

Every error message the adapter returns has the token replaced by `***`.

### D3. Error mapping by exit status and stderr, conflicts aborted
- Each `GitPort` method runs one or a few `git -C <dir>` commands through `Bun.spawn`, with `LC_ALL=C` so that messages are stable.
- Non-zero exits map to `GitErrorCode` by documented stderr patterns:
  - `already exists` or `not an empty directory` → `exists`
  - `not a git repository` or an unknown revision → `not-found`
  - `Authentication failed`, HTTP 401 or 403, or `terminal prompts disabled` → `unauthorized`
  - `[rejected]` or `non-fast-forward` → `rejected`
- All processes go through one injectable `CommandRunner` (`Bun.spawn` by default). Tests use a recording runner to check that no argument carries a token.
- Merge runs `git merge --no-ff -m <msg> <ref>`. On conflict the adapter reads `git diff --name-only --diff-filter=U`, runs `git merge --abort` and returns `conflict` with `details.paths`, so the worktree is unchanged as the contract requires.
- Fast-forward runs `git merge --ff-only`.
- Dirty checks use `git status --porcelain=v1 -z --untracked-files=all` before merge and fast-forward.
- `deleteBranch` decides `not-found` and "checked out" by querying refs and the worktree list, not by stderr, because that wording changed across git versions.
- Paths are normalised with `realpath`, so a projects root behind a symlink still compares equal.
- The adapter checks `git --version` once and refuses versions below 2.32.
- A directory counts as a repository only if `git rev-parse --show-toplevel` equals it. A folder nested inside another repository is therefore `not-found`, not the outer repository.
- Excludes go to `<git-common-dir>/info/exclude`, which the clone and all its worktrees share.
- Timeouts: local commands get 60 s and networked ones 10 min. On timeout the process is killed and the call returns `failed`.

### D4. `GitPort.deleteBranch` and idempotent excludes
- `deleteBranch(repoDir, branch)` deletes a local branch whether or not it is merged, since cleanup runs after a squash merge, where the branch is never an ancestor.
- It refuses a branch checked out in any worktree with `failed`, and a missing branch with `not-found`.
- `addExcludes` skips patterns already present, in the fake and the adapter alike, so reopening a session does not grow the file.

Both are additions to *GitPort repositories and worktrees*, implemented in the fake and added to `describeGitContract`.

`GitSubject` gains a fixture hook `readExcludes(repoDir): Promise<readonly string[]>`, so the suite can observe duplicates without a new port read method:
- `InMemoryGit` gets a matching control hook.
- The CLI subject reads `<git-common-dir>/info/exclude`.

Why a fixture hook: only tests need to read the file, so the port stays minimal.

### D5. Service API: values in, `Result` out, one mutex per clone
`RepoWorkspace` is a thin facade over three collaborators with one responsibility each:
- `ProjectClones`: clone, reuse, guard and excludes.
- `WorktreeLifecycle`: change and unit open, merge and remove.
- `Integration`: main clone fast-forward and push.

All three share one `Operation` runner that applies the per-clone queue, the span and the outcome log, so no method repeats that wrapping.

It is constructed with `{ git: GitPort, logger: Logger, tracer: Tracer, schemes?: readonly string[] }`. It exposes:
- `openProject`
- `openChange`, `openUnit`
- `mergeUnit`
- `removeUnit`, `removeChange`
- `fastForwardMain`
- `push`
- `excludeSkillLinks`

Every method returns `Async<T, RepoWorkspaceErrorCode>`, where the code is `GitErrorCode | "invalid-name" | "origin-mismatch" | "push-refused"`. Exact signatures are in plan.md › Contracts.

Calls that touch the same clone run one at a time through an in-process queue keyed by the clone path, because concurrent `worktree add` and `branch` calls race on git's ref locks. Calls on different clones run in parallel.

Why values and not settings or account lookups: it keeps the change independent of #19 and #31 (brainstorm Key Decisions).

### D6. Validation at the boundary
- `owner` and `repo` must match `^[A-Za-z0-9][A-Za-z0-9._-]*$` and must not end in `.git`.
- Change and unit names must be kebab-case (`^[a-z0-9]+(-[a-z0-9]+)*$`). Change names are at most 41 characters (01-workflow › Change names).
- Breaking either rule returns `invalid-name`, so no input can escape `<projects root>` or `.worktrees/`.
- Clone URLs must use an allowed scheme and carry no credentials. Allowed schemes default to `https:`; tests also allow `http:` for the local server. Anything else returns `invalid-name`.
- `push` accepts only `livespec/<change>` or `livespec/<change>--<unit>`, each part valid by the rules above. Anything else returns `push-refused`, including `main`, refspecs such as `livespec/x:main`, and `..`, so the integration branch can never be pushed by the app.
- The push URL is the clone's `remote.origin.url`, never the `pushurl`.

### D7. Origin comparison and clone preparation
- **Same repository:** two URLs name the same repository when they are equal after removing credentials, a trailing `/` and a trailing `.git`, and lower-casing the host.
- **Another origin:** an existing folder that is a repository with another `origin` returns `origin-mismatch`, and nothing is changed.
- **Not a repository:** a non-empty folder that is not a repository makes `clone` fail with `exists`, and nothing is changed. An empty folder is cloned into, as git does.
- **On every clone and reuse:** the service sets the push guard and excludes `.worktrees/`. Without the exclude, worktrees inside the clone make it untracked-dirty, and the main fast-forward's dirty check would refuse. This also repairs clones made before this change.

### D8. Observability
- Each public operation runs in `tracer.span("repo.<operation>")` with the attributes `owner`, `repo`, `change` and `unit` where known.
- Success logs `info`, a unit merge conflict logs `warn` with the paths, and a failed main fast-forward logs `error`.
- No field ever holds a token or a URL with credentials.

### D9. Composition
- `tokens.ts` gains `GitToken` and `RepoWorkspaceToken`.
- `AppAdapters` gains `git`. `wireApp` binds `GitToken` as a value and `RepoWorkspaceToken` as a singleton built from `GitToken`, `LoggerToken` and `TracerToken`.
- `composeApp` creates `new GitCli()`.
- No `AppConfig` field is added: git comes from `PATH`, and the projects root is a domain setting (30-platform › Bootstrap config).

### D10. End-to-end fixture: git smart HTTP behind Basic auth
Test support in `packages/repo-git/test/` starts `Bun.serve` on `127.0.0.1:0`. It answers 401 with `WWW-Authenticate: Basic` unless the expected credentials are sent, then runs `git http-backend` as CGI over bare repositories in a temporary directory.

The `GitCli` contract run uses `file://` remotes, which is fast. The acceptance tests use this server, so the credential helper, the clean stored URL and the authenticated push all run through real git. Tests set `GIT_CONFIG_GLOBAL=/dev/null` and `GIT_CONFIG_NOSYSTEM=1` through an adapter `env` option, so the developer's config cannot change the results.

## Risks / Trade-offs

- [stderr wording differs across git versions] → `LC_ALL=C`. The patterns are covered by the contract suite on CI's git and on macOS; a minimum of git 2.32 is documented (`GIT_CONFIG_COUNT` needs 2.31, `commit --trailer` needs 2.32).
- [`git http-backend` missing on a host] → it ships with git on Ubuntu and macOS. If it is absent, the e2e tests fail with a clear message rather than being skipped.
- [Main clone has local edits, so fast-forward fails] → it surfaces as `dirty` or `not-fast-forward`, and the caller shows a blocking problem (01-workflow › Ship step 4). Nothing is reset automatically.
- [The per-clone mutex is in-process only] → only one daemon runs per data directory (single-instance lock in app-daemon).
- [Force-deleting a branch loses unmerged unit commits] → `removeUnit` and `removeChange` are called only after a merge or an explicit abandon by the caller. This is stated in the API docs.

- [The host of `origin` is not pinned] → the re-check refuses a changed scheme and embedded credentials. An agent that can write `.git/config`, however, could still point `origin` (or `url.<x>.insteadOf`) at another `https` host, and the credential helper would answer it. Pinning needs a trusted origin held outside the clone, for example the Project's stored URL passed to `push` and `fastForwardMain`, which is a public API change. It is left to a follow-up change.
- [The child environment drops proxy and CA variables] → `HTTPS_PROXY`, `NO_PROXY`, `SSL_CERT_FILE` and `GIT_SSL_CAINFO` are not inherited. A host behind a proxy or a private CA must pass them through `GitCliOptions.env` from the composition root. This is documented in the package README.

## Migration Plan

No data migration. Clones made by hand before this change are reused and get the push guard on the next `openProject`.

## Open Questions

None.
