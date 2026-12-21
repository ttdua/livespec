## Why

Commands live in three places today (root `package.json` scripts, Rust and Go steps inlined in `ci.yml`, and the docs) and drift apart. Every pull request spends ~10 minutes of CI rerunning typecheck, lint, format and the whole OS-neutral suite, which the updated CI standards move to local git hooks. The pi-acp release also publishes without the preflight checks and draft-then-publish flow the release standard requires. Aligning now, before more packages land, keeps one command surface and a cheaper, clearer pipeline.

## What Changes

**Command surface**
- From: root `package.json` scripts (`check`, `typecheck`, `lint`, `format`, `format:check`, `test`, `build`, `test:smoke`, `test:e2e`, `test:journeys`, `test:journeys:replay`) plus Rust/Go commands inlined in workflows.
- To: a root `Taskfile.yml` (go-task) as the only home of repository commands, grouped with `:` (`fmt:*`, `lint:*`, `test:*`, `e2e:*`, `build:*`, `dev:web`, `check`, `setup`). Root `package.json` has no `scripts`; `apps/web` keeps its package-local scripts.
- Reason: one place to change a command; local and CI call the same names.
- Impact: breaking for contributors' muscle memory (`bun run check` → `task check`); needs go-task installed.

**Local gate**
- From: no git hooks; CI is the only enforcer.
- To: committed `lefthook.yml` — pre-commit `task fmt` + `task lint`, pre-push `task test` + `task test:os`; `task setup` installs it.
- Reason: fmt, lint and OS-neutral tests run on the developer machine, not CI.
- Impact: contributors install lefthook and go-task on the machine; `--no-verify` skips are a known, documented gap.

**Pull request CI**
- From: `ci.yml` with `lint`, `unit`, `build`, `rust`, `go`, `ci-ok` on every pull request.
- To: no pull request workflow while no macOS-specific test exists; `test:macos` is an empty task until then.
- Reason: CI only runs OS-specific tests; macOS is the chosen OS and has none yet.
- Impact: pull requests show no CI check; `e2e-ok` on `main` remains the gate before release.

**E2E**
- From: `e2e.yml` jobs call `bun run build`, `bun run test:e2e`, `bun run test:journeys:replay`.
- To: the jobs call `task e2e:playwright` (which builds the web app first) and `task e2e:journeys:replay`, with go-task installed by a pinned action.
- Impact: non-breaking.

**pi-acp release**
- From: preflight checks only `e2e-ok`; version check sits in each build job; publish via `softprops/action-gh-release`; no `concurrency`.
- To: every job has `timeout-minutes` and minimal `permissions`; preflight checks tag format, that the tagged commit is on `origin/main`, the crate version and `e2e-ok`; `concurrency: release-<ref>` without cancel; publish creates a draft and publishes it in the same job with `gh`, failing if the release already exists.
- Impact: non-breaking for consumers; a re-pushed existing release now fails instead of overwriting.

**Spec wording**
- Living specs naming root `bun run <script>` switch to the matching `task` name; behaviour unchanged.

## Capabilities

### New Capabilities

- `ci-pipeline`: the go-task command surface, the local git hooks, the stage split of CI workflows (no PR workflow until OS-specific tests exist, e2e on `main`) and SHA-pinned actions. The pi-acp release flow stays in `pi-acp` / *Release binaries*.

### Modified Capabilities

- `repo-scaffold`: *Single quality command* becomes `task check`; *Continuous integration* is removed (moved to `ci-pipeline`); *Contributor conventions* documents `task setup` and the `task` commands; command names in other requirements are renamed.
- `user-journeys`: *CI replay gate* moves from `ci.yml` to `e2e.yml` (matching the code); journey commands renamed to `task e2e:journeys:*`.
- `pi-acp`: *Release binaries* adds the release preflight and draft-then-publish flow.
- `adapter-bun-fork`, `domain-contracts`, `orchestrator`, `requests`, `skill-library`, `test-determinism`, `ui-shell-dialogs`, `usage-metrics`, `verify-runner`, `workflow-packs`: command names renamed only (`bun run test` → `task test`, `bun run check` → `task check`, …).

## Impact

- New: `Taskfile.yml`, `lefthook.yml`, `.github/actions/setup-task` (or pinned `go-task/setup-task`).
- Removed: `.github/workflows/ci.yml`, root `package.json` `scripts`.
- Changed: `.github/workflows/e2e.yml`, `.github/workflows/pi-acp-release.yml`, `AGENTS.md`, `README.md`, `packages/adapter-bun/README.md`, `packages/session-pool/README.md`, `tests/repo/{ci,scripts,agents-md,journeys}.test.ts`, comments naming `bun run …`, 12+ living specs (wording).
- Tools: go-task 3.55.0 and lefthook on contributor machines; no new npm dependency.
- Local gate scope grows: `task check` and pre-push now also run Rust fmt/clippy/tests and Go fmt/vet/tests (formerly the CI `rust`/`go` jobs), so contributors need cargo and go; these no longer run remotely.
- Repository settings: no required check to configure until `ci-ok` returns.
