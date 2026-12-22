## 1. Taskfile command surface

Blocked by: none

- [x] 1.1 Rewrite `tests/repo/scripts.test.ts` as the Taskfile guard (specs `ci-pipeline` *Task command surface*, *Grouped task names*, *OS-specific tests*; `repo-scaffold` *Single quality command*): parse `Taskfile.yml` with `Bun.YAML`, assert umbrella and leaf names, `desc`/`internal` on every task, strict `set`, `check` runs `lint` → `test` → `build:web` as sequential `cmds`, `lint:ts` has `--deny-warnings`, `lint:types` covers `scripts/design`, `crates/pi-acp` and `bun run --cwd apps/web typecheck`, `test:macos` limited to `darwin`, and root `package.json` has no `scripts`; watch it fail
- [x] 1.2 Add root `Taskfile.yml` per design Decision 1–2 (leaf commands moved from root `package.json` scripts and from `ci.yml` Rust/Go steps; internal `e2e:data`; `bunx` tasks guarded by a `node_modules` precondition) and remove `scripts` from root `package.json`
- [x] 1.3 Update `tests/repo/journeys.test.ts` (journey data dir and `CI=1` now asserted on `e2e:data` / `e2e:journeys:replay` tasks)
- [x] 1.4 Verify: `task --list`, `task check`, `task test:os`, `task lint:rust`, `task test:go` pass locally

## 2. Local git hooks

Blocked by: 1

- [x] 2.1 Add a hook-shape test (spec `ci-pipeline` *Local git hooks* / *Hook shape is guarded*) in `tests/repo/hooks.test.ts`; watch it fail
- [x] 2.2 Add `lefthook.yml` (pre-commit `piped: true`: `task fmt` with `stage_fixed`, then `task lint`; pre-push `task test`, `task test:os`) and the `setup` task
- [x] 2.3 Verify with `lefthook install`, `lefthook run pre-commit`, `lefthook run pre-push`, a throw-away commit with an oxlint error that is rejected, and one with an unformatted lint-clean file that is fixed and committed

## 3. CI workflows

Blocked by: 1, 2

- [x] 3.1 Rewrite `tests/repo/ci.test.ts` for the new shape (specs `ci-pipeline` *Pull request workflow*, *E2E after merge*, *Pinned CI actions*; `user-journeys` *CI replay gate*): workflow set `e2e.yml` + `pi-acp-release.yml`, no `pull_request` trigger, `e2e.yml` jobs call `task e2e:playwright` / `task e2e:journeys:replay` via `./.github/actions/setup-task`, no direct `bun run`/`bun test`/`bunx`/`cargo`/`go` in `e2e.yml`, `timeout-minutes` on every job, SHA pins kept; watch it fail
- [x] 3.2 Add `.github/actions/setup-task` composite pinning `go-task/setup-task` by SHA with Task 3.55.0
- [x] 3.3 Delete `.github/workflows/ci.yml`; switch `e2e.yml` jobs to `setup-task` + `task` commands
- [x] 3.4 Verify: `actionlint` clean, `task test:unit` green

## 4. pi-acp release hardening

Blocked by: 3

- [x] 4.1 Extend `tests/repo/ci.test.ts` with release assertions (spec `pi-acp` *Release binaries* / *Release workflow shape*): tag-only trigger, non-cancelling `release-${{ github.ref }}` concurrency, build needs preflight, preflight runs `scripts/release-preflight.sh`, no per-build version step, publish creates a draft before publishing, no `softprops/action-gh-release`; add `tests/repo/release-preflight.test.ts` that runs the script against a temp git repo (env scrubbed of `GIT_*`) with a fake `gh` returning check-runs JSON, for each failing check (including pending and stale-success `e2e-ok`) and the pre-release output; watch both fail
- [x] 4.2 Add `scripts/release-preflight.sh` (tag pattern, ancestor of `origin/main`, crate version, latest completed `e2e-ok` is `success`; outputs `prerelease`) with `set -euo pipefail`
- [x] 4.3 Update `pi-acp-release.yml`: concurrency, `timeout-minutes` and minimal `permissions` per job, preflight with `fetch-depth: 0` calling the script, drop the build-job version check, artifact `retention-days: 7`, publish with `gh release create --draft --verify-tag … && gh release edit --draft=false`, fail when a release or draft for the tag exists
- [x] 4.4 Verify: `actionlint`, `shellcheck scripts/release-preflight.sh`, `task test:unit` green

## 5. Docs and spec wording

Blocked by: 1, 2, 3

- [x] 5.1 Update `tests/repo/agents-md.test.ts` for the `task` names, `task setup`, and the go-task / lefthook install line (spec `repo-scaffold` *Contributor conventions*, `user-journeys` *Rule for later changes*); watch it fail
- [x] 5.2 Rewrite `AGENTS.md` Commands section around `task` (setup, check and its steps, e2e, journeys record/replay, smoke, Playwright port) plus the release recovery note; add the install + `task setup` line to `README.md`
- [x] 5.3 Rename `bun run <script>` mentions in `packages/adapter-bun/README.md`, `packages/session-pool/README.md`, `scripts/check-web-structure.ts`, `tests/e2e/binary.e2e.ts`, `tests/e2e/support/port.ts`, `packages/references/src/server/item-source.types.test.ts` per design Decision 7
- [x] 5.4 Verify: `task check` green and `rg 'bun run (check|typecheck|lint|format|test|build)'` finds no hit outside `openspec/`, `docs/design/`, `scripts/design/`
- [x] 5.5 At sync/archive, edit the Purpose lines of `openspec/specs/repo-scaffold/spec.md` (`task check`, CI moved to `ci-pipeline`) and `openspec/specs/test-determinism/spec.md` (`task test:unit`) by hand

## 6. Parallel unit tests

Blocked by: 1, 5

- [x] 6.1 Add the determinism guard (spec `test-determinism` *Own web build in a test is refused*) in `tests/repo/test-determinism.test.ts` with a fixture, and the `test:unit` shape assertion (spec `ci-pipeline` *Unit task shape is guarded*) in `tests/repo/scripts.test.ts`; watch both fail
- [x] 6.2 Make `tests/support/web-binary.ts`, `tests/web/executable.test.ts` and `tests/web/telemetry/bundle.test.ts` use the prepared `apps/web/build/server` instead of spawning a build; `test:unit` gets `deps: [build:web]` and runs `bun test --parallel {{.CLI_ARGS}}`
- [x] 6.3 Run the three idle-stream cases in `tests/web/live/idle-stream.test.ts` with `test.concurrent`, keeping every assertion and the real idle wait
- [x] 6.4 Verify: serial `bun test` count recorded; `task test:unit` three times in a row, each green with the same count; record wall times; `task check` green

## 7. Faster lint hook

Blocked by: 6

- [x] 7.1 Add repository tests (spec `ci-pipeline` *Fast type check*, *Skipped when unchanged*): `lint:types` umbrella over the four leaves with `bun check --no-script -p <project>` for root, `scripts/design`, `crates/pi-acp` and `svelte-check` for the web app; each leaf and `build:web` declare `sources` including `bun.lock` and their tsconfig chain; `test:unit` uses `--timings .task/bun-test-timings.json --update-timings`; `.task/` is gitignored; a fixture project with a deliberate type error makes `bun check` fail; watch them fail
- [x] 7.2 Update `Taskfile.yml` and `.gitignore` per design Decision 10; update `AGENTS.md` `task check` step list
- [x] 7.3 Verify: `task lint` wall time after a TS edit, after a docs-only edit and with no change; `task test:unit` twice (second uses timings), each green with the Task 6 count; `task check` green

## 8. Worker cap for parallel unit tests

Blocked by: 7

- [x] 8.1 Extend the `test:unit` shape test in `tests/repo/scripts.test.ts` (spec `ci-pipeline` *Unit task shape is guarded*): `bun test --parallel={{.TEST_WORKERS}}`, `TEST_WORKERS` from `LIVESPEC_TEST_WORKERS` or half of `getconf _NPROCESSORS_ONLN`, minimum 1, no bare `--parallel`; watch it fail
- [x] 8.2 Update `Taskfile.yml` `test:unit` per design Decision 11 and document `LIVESPEC_TEST_WORKERS` in `AGENTS.md`
- [x] 8.3 Verify (spec *Parallel run passes on a busy machine*): `task test:unit` while one CPU-bound process per online core runs beside it, green with the serial count; then `task check` once green

## 9. Hook-safe test environment

Blocked by: 8

- [x] 9.1 Add tests (spec `ci-pipeline` *Hook-safe test environment*): a canary test that runs `task test:unit -- <one small git test file>` with `GIT_DIR`/`GIT_INDEX_FILE`/`GIT_WORK_TREE` pointing at a temp canary repo and asserts its config, refs, index and files are unchanged; a Taskfile shape assertion that every `test:*` command runs through `scripts/without-git-env.sh`; determinism rule R8 (git spawn spreading `process.env` without `withoutGitEnv`) with fixtures; watch them fail
- [x] 9.2 Add `scripts/without-git-env.sh`, route the `test:unit`, `test:rust`, `test:go` and `test:macos` commands through it, add `withoutGitEnv` to `packages/repo-git/test/support/temp.ts` and use it in `gitSync`, `http-git-server.ts` `headOf` and `acceptance.e2e.test.ts`
- [x] 9.3 Verify: canary test green; `shellcheck`; `task check` green; a real `git push --dry-run`-style hook run (`lefthook run pre-push` from inside a git hook environment) leaves `.git/config` and the branch ref unchanged

