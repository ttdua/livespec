## Context

The repository is a Bun workspace plus one Rust crate (`crates/pi-acp`) with a Go bridge (`crates/pi-acp/pig-bridge`). Commands are root `package.json` scripts; `ci.yml` re-implements Rust and Go commands inline. `tests/repo/ci.test.ts`, `scripts.test.ts`, `agents-md.test.ts` and `journeys.test.ts` pin today's workflow shape and script strings, so they change with this design. `playwright.config.ts` and `e2e/app.ts` spawn the dev server through `bun run --cwd apps/web dev`, a package-local script that stays.

## Goals / Non-Goals

**Goals:**
- `Taskfile.yml` is the only source of repository commands; CI and hooks call `task <name>`.
- Hooks enforce fmt/lint (pre-commit) and OS-neutral tests (pre-push) locally.
- Workflows follow the stage split: no PR workflow yet, `e2e.yml` on `main`, tag-triggered release with a full preflight.
- Repository tests keep guarding the shape (Taskfile tasks, hook commands, workflow set, release preflight).

**Non-Goals:**
- Cosign signing, Homebrew, container images.
- A `cache.yml`: the only sizeable cache is Rust, used by the release only; a cold release build is accepted.
- Adding macOS-specific tests or the `test-macos` job.
- Changing what any existing `bun run` command does (the Rust and Go commands join the local gate; see Risks).

## Decisions

1. **Task layout.** Leaf tasks hold the commands; umbrella tasks fan out with `deps` (parallel, `failfast: true`) except `e2e` (sequential: both suites share the dev fixture store) and `check`, which use sequential `cmds` with `{task: …}` so the first failure stops it (keeps *Single quality command*).

   | Umbrella | Leaves (command) |
   |---|---|
   | `fmt` | `fmt:ts` (`bunx oxfmt`), `fmt:rust` (`cargo fmt --all`), `fmt:go` (`gofmt -w .` in the bridge) |
   | `lint` | `lint:types` (umbrella; leaves `bun check --no-script -p` for `.`, `scripts/design`, `crates/pi-acp` and `svelte-check` for `apps/web`, see Decision 10), `lint:ts` (`bunx oxlint --type-aware --deny-warnings` then `bun scripts/lint/check-exceptions.ts`), `lint:format` (`bunx oxfmt --check`), `lint:rust` (`cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D warnings`), `lint:go` (`gofmt -l` must be empty, `go vet ./...`) |
   | `test` | `test:unit` (`bun test {{.CLI_ARGS}}`), `test:rust` (`cargo test --workspace`), `test:go` (`go test ./...`) |
   | `test:os` | `test:macos` (`platforms: [darwin]`, echoes "no macOS-specific tests yet") |
   | `e2e` | `e2e:playwright` (`deps: [build:web]`, `bunx playwright test`), `e2e:journeys:replay` (fresh `.e2e/data`, `CI=1`, `bunx e2e run`) |
   | manual | `e2e:journeys:record` (fresh `.e2e/data`, `bunx e2e run {{.CLI_ARGS}}`), `test:smoke` (`bun test packages/session-pool/src/acp/smoke`) |
   | `build` | `build:web` (`bun run --cwd apps/web build`), `build:pi-acp` (`cargo build --release -p pi-acp`) |
   | other | `dev:web`, `check` (`lint` → `test` → `build:web`), `setup` (`lefthook install`), `default` (`task --list`) |

   `check` builds only the web app, as today; Rust/Go lint and tests join `check` through `lint`/`test`, which is new local coverage replacing the CI `rust`/`go` jobs. Commands longer than five lines go to `scripts/*.sh`.

   `bunx <tool>` resolves the pinned devDependency in `node_modules/.bin`, so no version drifts. The journey data dir setup (`rm -rf .e2e/data && mkdir -p …`) becomes an internal task `e2e:data` shared by record and replay.

2. **Strict shell.** Root `set: [errexit, nounset, pipefail]`, `silent: true`, `output: prefixed`. No `dotenv`: the repo forbids `.env` for e2e model variables, and the app reads `LIVESPEC_*` from the shell.

3. **Go-task in CI.** Pin `go-task/setup-task` by full SHA with `version: 3.55.0`, inside the existing composite pattern: a new `.github/actions/setup-task` composite so the pin lives in one place. `e2e.yml` jobs use it next to `setup-bun`.

4. **Hooks.** `lefthook.yml`: `pre-commit` (`piped: true`, so fmt finishes before lint reads the files; `skip: [merge, rebase]`) `task fmt` with `stage_fixed: true`, then `task lint`; `pre-push` `task test` and `task test:os`. Lefthook and go-task are machine installs (`brew install go-task lefthook`), documented in `AGENTS.md` and `README.md`; `task setup` runs `lefthook install`.

5. **No PR workflow.** `ci.yml` is deleted. `tests/repo/ci.test.ts` asserts the workflow set is `e2e.yml` and `pi-acp-release.yml`, and that no workflow triggers on `pull_request` while `Taskfile.yml`'s `test:macos` has no tests — simplest form: assert no workflow has `pull_request`. Adding `test-macos` later updates that test deliberately.

6. **Release.** `pi-acp-release.yml`:
   - `concurrency: { group: release-${{ github.ref }}, cancel-in-progress: false }`.
   - `preflight` (checkout with `fetch-depth: 0`) runs `scripts/release-preflight.sh`: tag matches `^pi-acp-v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$`; `git merge-base --is-ancestor "$GITHUB_SHA" origin/main`; tag version equals the `pi-acp` crate version; latest completed `e2e-ok` check run on the commit is `success`. Outputs `prerelease`.
   - The per-build version check is removed (preflight owns it).
   - `release` job: fail if `gh release list` (drafts included) already has the tag; then `gh release create "$TAG" --draft --verify-tag --generate-notes [--prerelease] dist/*` and `gh release edit "$TAG" --draft=false`, with `GH_TOKEN` and `GH_REPO` set. `softprops/action-gh-release` is removed.
   - Build/upload stays; artifact `retention-days: 7`.
   - Top-level `permissions: contents: read`; `preflight` adds `checks: read`, `release` adds `contents: write`; every job gets `timeout-minutes`.

7. **Renames in specs and docs.** Mapping: `bun run check`→`task check`, `typecheck`→`task lint:types`, `lint`→`task lint:ts`, `format:check`→`task lint:format`, `format`→`task fmt:ts`, `test`→`task test:unit`, `build`→`task build:web`, `test:e2e`→`task e2e:playwright`, `test:journeys`→`task e2e:journeys:record`, `test:journeys:replay`→`task e2e:journeys:replay`, `test:smoke`→`task test:smoke`. A bare `bun test` that means the tool (e.g. "tested with `bun test`") stays. Archived changes and `docs/design/workbench/04-change-briefs.md` / `scripts/design/briefs.ts` are historical briefs and stay as written.

8. **Repository tests.** `scripts.test.ts` becomes a Taskfile test: parses `Taskfile.yml` with `Bun.YAML`, asserts `check` runs `lint`, `test`, `build:web` in order via `cmds`, `lint:ts` has `--deny-warnings`, `lint:types` covers `scripts/design` and `crates/pi-acp`, every task has `desc` or `internal`, and root `package.json` has no `scripts`. `journeys.test.ts` asserts the `e2e:data` setup and the `CI=1` replay. `agents-md.test.ts` asserts the `task` names. `ci.test.ts` adapts to the new set and release preflight. A new assertion checks `lefthook.yml` hook commands.

9. **Faster unit tests without changing results.** Measured: `task test:unit` 581 s serial, of which 403 s are the three idle-stream cases (each waits past the real 120 s idle timeout) and ~146 s the other ~8 000 tests. A trial `bun test --parallel` (10 workers) took 436 s with 7 failures, all from `tests/support/web-binary.ts`, `tests/web/executable.test.ts` and `tests/web/telemetry/bundle.test.ts` each spawning `bun run --filter @livespec/web build` per process and colliding on Vite's build lock. Fix: `test:unit` gets `deps: [build:web]` and `bun test --parallel`; those three helpers stop building and use `apps/web/build/server` (failing with "run `task build:web` first" when missing); the three idle-stream cases run with `test.concurrent` (each already launches its own server). Expected ~2.5-3 min. Nothing is skipped or shortened; a new determinism guard refuses a test that spawns its own web build (shared-resource class). Rejected: moving the waiting tests to CI (checks idle timeout only after merge) and shortening the idle timeout by env (no longer tests the production value).

10. **Faster lint hook.** Measured `task lint` 45 s: `tsc -p .` (TypeScript 6.0.3) 15 s, `svelte-check` 12 s, oxlint 4 s. `bun check` (built into the pinned Bun 1.4.5, a port of typescript-go) checks the root project in 1.3 s with the same result, and reports the same TS2322 at the same position on a deliberate error. Decisions: `lint:types` becomes an umbrella over four parallel leaves `lint:types:root`, `lint:types:design`, `lint:types:pi-acp` (each `bun check --no-script -p <project>`) and `lint:types:web` (`svelte-check`, still on TypeScript 6); `typescript@6.0.3` stays for `svelte-check`, `oxlint-tsgolint` and editors. Leaves get `sources` (checksum) so an unchanged input skips them; every leaf's `sources` include the lockfile and the tsconfig files it reads. `test:unit` adds `--timings .task/bun-test-timings.json --update-timings` so `--parallel` starts the slowest files first; `.task/` is gitignored. `build:web` gets `sources`/`generates` so an unchanged web app skips the build. Expected pre-commit ~12 s on a TS change (floor: `svelte-check`), ~2 s on docs-only commits. Bun 1.5 / TypeScript 7.1 / `svelte-check --tsgo` are tracked separately in #270.

11. **Worker cap.** The finalize run of `task check` failed six tests by timeout while an unrelated cargo build kept the load average at 41 on 10 cores; the same files pass alone (44/44). Bare `--parallel` starts one worker per core, so test processes that spawn git, cargo or the server compete with each other and with outside work. `test:unit` now runs `bun test --parallel={{.TEST_WORKERS}}`, where `TEST_WORKERS` is `$LIVESPEC_TEST_WORKERS` or half of `getconf _NPROCESSORS_ONLN` (minimum 1). Flaky class: shared resource (CPU); the guard is the `test:unit` shape assertion. Removing the CPU dependence from the affected tests is tracked in #272.

12. **Hook-safe test environment.** During the finalize push, the pre-push hook ran `task test` with the `GIT_DIR`/`GIT_INDEX_FILE`/`GIT_WORK_TREE` that git exports to hooks. `packages/repo-git/test/support/temp.ts` (`gitSync`) and two other helpers spread `process.env` into git children, so `git init --bare` set `core.bare=true` and `http.receivepack=true` in the shared `.git/config`, a seed commit deleting every file landed on `ci/optimize-ci-cd`, and the worktree index was replaced. Nothing reached the remote (the hook failed the push); the config, ref and index were restored from the reflog. Fix in two layers: (a) a `scripts/without-git-env.sh` wrapper (`env -u` every `GIT_*` name found in the environment, then `exec "$@"`) runs every test task command, so no test, existing or future, sees hook variables; (b) the git-spawning helpers (`temp.ts` `gitSync`, `http-git-server.ts` `headOf`, `acceptance.e2e.test.ts` push) drop `GIT_*` from `process.env` through one shared `withoutGitEnv(env)` in `packages/repo-git/test/support/temp.ts`. Guards: a repository test runs `task test:unit` on a small file under a canary `GIT_DIR` and asserts the canary is untouched, and determinism rule R8 refuses a test-support file that spreads `process.env` into a `git` spawn without `withoutGitEnv`. Flaky class: shared resource (the repository the hook runs in).

13. **Wait limits.** The gate must pass on a machine under normal load; passing under heavy outside load is not a requirement (user decision, 2026-12-22). The limits that heavy load exceeded get more room: bun default 5 s to 30 s (`--timeout` in `test:unit`), adapter frames 10 s to 30 s, web server start 10 s to 25 s, ACP `until` 3 s to 10 s. This is an approved exception to the "no timeout raises" rule: a green run is no slower, only a hang is reported later.

## Risks / Trade-offs

- [Contributors skip hooks (`--no-verify`) or lack go-task, PRs land unchecked] → `AGENTS.md` and README state `task setup` after clone; `e2e-ok` on `main` and release preflight block a broken release; reintroduce `ci-ok` when the first macOS test exists.
- [Rust/Go now run in `task check`/pre-push, needing cargo and go locally] → documented; pre-push runs them in parallel and cargo caches incrementally.
- [`bunx` resolving a non-pinned tool when `node_modules` is missing] → tasks that use `bunx` declare `preconditions` that `node_modules` exists with a message to run `bun install`.
- [Wide rename in living specs mis-edits a requirement] → rename is mechanical by the mapping above; spec review checks only names changed.
- [*Strict TypeScript* says scripts under `scripts/` are not type-checked, yet `typecheck` already runs `tsc -p scripts/design`] → pre-existing wording drift, left unchanged here (rename-only); fix in a follow-up (issue: pending).
- [`repo-scaffold` and `test-determinism` Purpose lines name `bun run …` and deltas cannot edit Purpose] → edit them by hand at sync/archive (tasks 5.5).
- [`--parallel` exposes another shared-resource test] → accept only after three consecutive green parallel runs; any new collision gets its own guard per the flaky-test rule.
- [A stale `apps/web/build/` when a test file is run alone with `bun test <file>`] → the helpers fail with "run `task build:web` first" only when the build is missing; `task test:unit` always rebuilds first (9 s).
- [`bun check` reports a different error set than `tsc` 6] → a repository test plants a type error in a fixture project and asserts `bun check` fails on it; #270 moves to TypeScript 7.1 where `bun check` and `tsc` share semantics.
- [`sources` misses an input, so a changed file is skipped] → `sources` are guarded by a repository test (each `lint:types:*` and `build:web` leaf lists its project dir, the tsconfig chain and `bun.lock`); CI never relies on the checksum cache because `.task/` is not restored.
- [Release now fails on an existing release] → intended; recovery (delete stray draft, re-run) documented in `AGENTS.md`.

## Migration Plan

One pull request. After merge, contributors run `brew install go-task lefthook && task setup`. Rollback is a revert of the merge commit. No release is cut by this change; the next `pi-acp-v*` tag exercises the new release flow.
