# optimize-ci-cd Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Move every repository command into a grouped go-task `Taskfile.yml`, enforce the local gate with lefthook, drop the pull request workflow, switch `e2e.yml` to `task`, and harden the pi-acp release.

**Architecture:** `Taskfile.yml` owns all commands as `:`-grouped leaves under umbrella tasks; `lefthook.yml` and the workflows only call `task <name>`. Repository tests under `tests/repo/` parse the YAML (`Bun.YAML`) and guard the shape. Release preflight logic lives in `scripts/release-preflight.sh`, tested against a temp git repo with a fake `gh`.

**Tech Stack:** go-task 3.55.0, lefthook 2.x, GitHub Actions, Bun 1.4.5 (`bun:test`, `Bun.YAML`), bash.

## Global Constraints

- Root `package.json` has no `scripts`; `apps/web/package.json` keeps `dev`, `build`, `preview`, `typecheck` unchanged.
- No new package dependency; go-task and lefthook are machine installs.
- Every non-local `uses:` pinned to a 40-char SHA; every job has `timeout-minutes`.
- Taskfile root: `version: '3'`, `set: [errexit, nounset, pipefail]`, `silent: true`, `output: prefixed`, no `dotenv`.
- Task is pinned to `3.55.0` in exactly one place: `.github/actions/setup-task/action.yml`.
- `go-task/setup-task` pin: `a00fbb05ce67b35648be3c78cbc9fd85354c757e` (tag `v2`; re-resolve with `gh api repos/go-task/setup-task/git/ref/tags/v2` if it moved, and record the SHA).
- English for code, comments, docs and commits; follow `coding-standards`.
- Lint suppressions in production code need an approved `lint/exceptions.json` entry; none expected.

## Review Focus

- Running a `bunx` task before `bun install` → fails with "run `bun install` first", not a network fetch of an unpinned tool. Pin in Task 1 (`preconditions` test).
- `task check` must stop at the first failing step (spec *Later steps do not run after a failure*) → `check` uses sequential `cmds`, not `deps`. Pin in Task 1.
- `task test:os` on Linux (contributor or runner) → there is no `test:linux`; it must not crash `task check`. `test:os` maps only `darwin`→`test:macos` and prints "no OS-specific tests for <os>" elsewhere. Pin in Task 1.
- Preflight fed a tag with a leading `v` but wrong prefix (`v0.1.0`), a tag on a branch commit not on `main`, an `e2e-ok` still `in_progress`, or a stale `success` superseded by a newer `failure` → fail naming the check. Pin in Task 4.
- Preflight tests run inside the pre-push hook, where git exports `GIT_DIR`/`GIT_INDEX_FILE` → the temp repo must never touch the real one. Pin in Task 4 (scrubbed env + `GIT_DIR=/nonexistent` case).
- Re-pushing a tag whose release (or stray draft) exists → publish job fails before uploading anything. Pin in Task 4 (workflow test asserts the draft-aware `gh release list` guard precedes `gh release create`).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `Taskfile.yml` task names | new | Umbrellas `fmt`, `lint`, `test`, `test:os`, `e2e`, `build`, `check`, `setup`, `default`; leaves `fmt:ts`, `fmt:rust`, `fmt:go`, `lint:types`, `lint:ts`, `lint:format`, `lint:rust`, `lint:go`, `test:unit`, `test:rust`, `test:go`, `test:macos`, `e2e:playwright`, `e2e:journeys:replay`, `e2e:journeys:record`, `test:smoke`, `build:web`, `build:pi-acp`, `dev:web`; internal `e2e:data`, `deps:node`. `test:unit`, `e2e:journeys:record`, `test:smoke` forward `{{.CLI_ARGS}}` | yes (contributor CLI) |
| root `package.json` `scripts` | modified (removed) | field absent | yes |
| `lefthook.yml` | new | `pre-commit: { piped: true, commands: { fmt: { priority: 1, run: task fmt, stage_fixed: true }, lint: { priority: 2, run: task lint } } }`, `pre-push: { parallel: true, commands: { test: { run: task test }, test-os: { run: task test:os } } }` | yes |
| `.github/actions/setup-task` | new | composite, no inputs; step `uses: go-task/setup-task@<sha>` with `version: 3.55.0` | no |
| `scripts/release-preflight.sh` | new | `release-preflight.sh <tag> <sha>`; env `GH_TOKEN`, `GITHUB_REPOSITORY`; reads `Cargo.toml`/`cargo metadata` for crate `pi-acp`; on success writes `prerelease=<true\|false>` to `$GITHUB_OUTPUT` (stdout when unset); reads check runs with `gh api … | jq` so the filter runs for real; fails `e2e-ok` when no completed run exists or the latest completed one is not `success`; on failure exits 1 with `preflight: <check> failed: <detail>` on stderr, `<check>` ∈ `tag-format`, `on-main`, `crate-version`, `e2e-ok` | no |
| `lint:types:*` leaves | new | `lint:types:root|design|pi-acp` = `bun check --no-script -p <project>`, `lint:types:web` = `bun run --cwd apps/web typecheck`; `lint:types` = umbrella with `failfast: true` | yes (contributor CLI) |
| `scripts/without-git-env.sh` | new | `without-git-env.sh <cmd> [args…]`: execs `<cmd>` with every `GIT_*` variable unset | no |
| `withoutGitEnv()` (`packages/repo-git/test/support/temp.ts`) | new | `(env: Record<string, string \| undefined>) => Record<string, string>` without `GIT_*` keys | no |
| `test:unit` task | modified | `deps: [deps:node, build:web]`, cmd `bun test --parallel={{.TEST_WORKERS}} …` (`TEST_WORKERS` = `$LIVESPEC_TEST_WORKERS` or half the online cores, min 1) | yes (contributor CLI; name unchanged) |
| `builtServerDir()` (`tests/support/web-binary.ts`) | modified | same signature; uses prepared `apps/web/build/server`, throws when missing | no |
| `pi-acp-release.yml` jobs | modified | `preflight` (step `id: check`, job output `prerelease`) → `build` (matrix, unchanged targets) → `release` | no |
| `.github/workflows/ci.yml` | modified (deleted) | — | no |

---

## Task 1: Taskfile command surface — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `Taskfile.yml`
- Create: `tests/repo/fixtures/taskfile/Taskfile.yml`
- Modify: `package.json` (remove `scripts`), `tests/repo/scripts.test.ts` (rewrite), `tests/repo/journeys.test.ts`

**Interfaces:**
- Produces: the `Taskfile.yml` task names contract (used by Tasks 2–5).

- [ ] **Step 1: Rewrite `tests/repo/scripts.test.ts` as the Taskfile guard.** Load `Taskfile.yml` with `Bun.YAML.parse`, type it locally (`{ version: string; set?: string[]; tasks: Record<string, { desc?: string; internal?: boolean; cmds?: unknown[]; deps?: unknown[]; platforms?: string[]; preconditions?: unknown[] }> }`) with a guard like `ci.test.ts`'s `isWorkflow`. Tests:
  - `"Taskfile declares the grouped tasks"`: every name in the contract table exists.
  - `"every task has a desc or is internal"`.
  - `"commands run under a strict shell"`: `set` equals `["errexit","nounset","pipefail"]`.
  - `"check runs lint, test and build:web in order"`: `check.cmds` deep-equals `[{task:"lint"},{task:"test"},{task:"build:web"}]` and `check.deps` is undefined.
  - `"a failing leaf fails its umbrella and is named"` (spec *Umbrella runs its group*): fixture `tests/repo/fixtures/taskfile/Taskfile.yml` with umbrella `lint` (`deps: [a, b]`), `b` runs `exit 1`; spawn `task --dir <fixture> lint`; expect non-zero exit and output naming `b`.
  - `"umbrellas fan out to their leaves"`: `fmt.deps` = `fmt:ts, fmt:rust, fmt:go`; `lint.deps` = the five lint leaves; `test.deps` = `test:unit, test:rust, test:go`; `e2e.cmds` = `[{task: e2e:playwright}, {task: e2e:journeys:replay}]`; `build.deps` = `build:web, build:pi-acp`.
  - `"warnings fail lint and web typecheck"`: `lint:ts` cmds text contains `--deny-warnings`; `apps/web/package.json` `typecheck` contains `--fail-on-warnings`.
  - `"typecheck covers the TypeScript outside the root project"`: `lint:types` cmds text contains `tsc -p .`, `tsc -p scripts/design`, `tsc -p crates/pi-acp`, `bun run --cwd apps/web typecheck`.
  - `"test:macos runs only on darwin"`: `platforms` = `["darwin"]`.
  - `"test:os succeeds on other OSes"` (spec *Other OS has no OS-specific task*): spawn `task test:os OS_OVERRIDE=linux`; expect exit 0 and stdout `no OS-specific tests for linux`. Assert behaviour, not the literal `if`/`case` text.
  - `"test:os succeeds on other OSes"`: `test:os` maps `darwin` to `test:macos` and every other OS to `echo "no OS-specific tests for {{OS}}"`.
  - `"bun tasks require installed dependencies"`: every task whose cmds text matches `/\bbunx?\b/` has `deps:node` in `deps`, and every `bunx` call has `--no-install`.
  - `"root package.json declares no scripts"` (spec *No root package scripts*).
- [ ] **Step 2:** Run `bun test tests/repo/scripts.test.ts` → FAIL (no `Taskfile.yml`).
- [ ] **Step 3: Write `Taskfile.yml`.** Header comment: `# pre-commit hook = fmt + lint, pre-push = test + test:os; CI runs only e2e (and test:<os> once OS-specific tests exist).` Root settings per Global Constraints. Commands from design Decision 1:
  - `fmt:ts` `bunx oxfmt`; `fmt:rust` `cargo fmt --all`; `fmt:go` `gofmt -w .` with `dir: crates/pi-acp/pig-bridge`.
  - `lint:types`: `bunx tsc -p .`, `bunx tsc -p scripts/design`, `bunx tsc -p crates/pi-acp`, `bun run --cwd apps/web typecheck`.
  - `lint:ts`: `bunx oxlint --type-aware --deny-warnings`, `bun scripts/lint/check-exceptions.ts`. `lint:format`: `bunx oxfmt --check`.
  - `lint:rust`: `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D warnings`. `lint:go` (dir bridge): `test -z "$(gofmt -l .)" || { gofmt -l .; exit 1; }`, `go vet ./...`.
  - `test:unit` `bun test {{.CLI_ARGS}}`; `test:rust` `cargo test --workspace`; `test:go` (dir bridge) `go test ./...`.
  - `test:macos` (`platforms: [darwin]`) `echo "no macOS-specific tests yet"`. `test:os`: `vars: { OS_NAME: '{{.OS_OVERRIDE | default OS}}' }`, `cmds: [{ task: 'test:macos', if: '[ "{{.OS_NAME}}" = darwin ]' }, { cmd: 'echo "no OS-specific tests for {{.OS_NAME}}"', if: '[ "{{.OS_NAME}}" != darwin ]' }]` (verify `if` on cmd entries in 3.55.0; fall back to a shell `case`).
  - `e2e:data` (internal): `rm -rf .e2e/data && mkdir -p .e2e/data`. `e2e:playwright`: `deps: [build:web]`, `bunx playwright test {{.CLI_ARGS}}`. `e2e:journeys:replay`: `cmds: [{task: e2e:data}, 'bunx e2e run']`, `env: { CI: "1", LIVESPEC_DATA_DIR: "{{.ROOT_DIR}}/.e2e/data" }`. `e2e:journeys:record`: same without `CI`, `bunx e2e run {{.CLI_ARGS}}`.
  - `test:smoke` `bun test packages/session-pool/src/acp/smoke {{.CLI_ARGS}}`.
  - `build:web` `bun run --cwd apps/web build`; `build:pi-acp` `cargo build --release -p pi-acp`; `dev:web` `bun run --cwd apps/web dev {{.CLI_ARGS}}`.
  - `deps:node` (internal): `preconditions: [{ sh: test -x node_modules/.bin/oxlint, msg: "run `bun install` first" }]`; every task whose commands start with `bun` or `bunx` lists it in `deps`; `bunx` calls use `bunx --no-install` so a missing bin never fetches an unpinned tool.
  - `setup` `lefthook install`; `default` `{{.TASK_EXE}} --list`; `check` per Step 1. Umbrellas with parallel `deps` set `failfast: true`.
  - `e2e` runs `e2e:playwright` then `e2e:journeys:replay` as sequential `cmds` (they share the dev fixture store locally), not `deps`.
- [ ] **Step 4:** Delete the `scripts` object from root `package.json`.
- [ ] **Step 5: Update `tests/repo/journeys.test.ts`** test `"journey scripts create the data dir before running e2e"` → `"journey tasks create the data dir before running e2e"`: `e2e:data` cmds contain `rm -rf .e2e/data && mkdir -p .e2e/data`; `e2e:journeys:replay` and `:record` run `e2e:data` first and set `LIVESPEC_DATA_DIR`; only `replay` sets `CI: "1"`.
- [ ] **Step 6:** Run `bun test tests/repo/scripts.test.ts tests/repo/journeys.test.ts` → PASS.
- [ ] **Step 7:** Run `task --list`, `task test:os`, `task lint:rust`, `task test:go`, `task check` → all exit 0; a deliberate type error makes `task check` stop before `test` (revert it).
- [ ] **Step 8: Commit** `build: move repository commands into a grouped Taskfile`.

## Task 2: Local git hooks — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Easy
**Blocked by:** Task 1

**Files:**
- Create: `lefthook.yml`, `tests/repo/hooks.test.ts`

**Interfaces:**
- Consumes: task names `fmt`, `lint`, `test`, `test:os`, `setup`.

- [ ] **Step 1: Write `tests/repo/hooks.test.ts`** `"hooks run the local gate"` (spec *Hook shape is guarded*): parse `lefthook.yml`; assert `pre-commit.piped === true` and `pre-commit.parallel` is not `true`, `pre-commit.commands.fmt.run === "task fmt"` with `priority` 1, `.stage_fixed === true`, `lint` `priority` 2, `pre-commit.commands.lint.run === "task lint"`, `pre-push.commands.test.run === "task test"`, `pre-push.commands["test-os"].run === "task test:os"`; parse `Taskfile.yml` and assert `setup.cmds` contains `lefthook install`.
- [ ] **Step 2:** `bun test tests/repo/hooks.test.ts` → FAIL.
- [ ] **Step 3:** Write `lefthook.yml` per the contract, with `skip: [merge, rebase]` on `pre-commit`. Task 5's AGENTS.md text notes that `stage_fixed` restages whole files after `task fmt`.
- [ ] **Step 4:** `bun test tests/repo/hooks.test.ts` → PASS.
- [ ] **Step 5:** `task setup`, `lefthook run pre-commit`, `lefthook run pre-push` → exit 0. Add `const x: number = "a"` style oxlint error in a scratch `.ts`, `git commit` → rejected (spec *Commit runs lint*); a lint-clean but unformatted scratch `.ts` → commit succeeds with the file reformatted (spec *Unformatted file is fixed on commit*); a failing `expect(1).toBe(2)` scratch test, `lefthook run pre-push` → non-zero (spec *Push runs the tests*). Remove scratch files.
- [ ] **Step 6: Commit** `build: run fmt, lint and tests in lefthook git hooks`.

## Task 3: CI workflows — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Normal
**Blocked by:** Task 1, Task 2 (added: Task 2 makes throw-away commits and runs the hooks over the whole tree; one worktree and one git index, so Tasks 2 and 3 run in sequence)

**Files:**
- Create: `.github/actions/setup-task/action.yml`
- Modify: `.github/workflows/e2e.yml`, `tests/repo/ci.test.ts`
- Delete: `.github/workflows/ci.yml`

**Interfaces:**
- Consumes: task names `e2e:playwright`, `e2e:journeys:replay`.
- Produces: `./.github/actions/setup-task` (used by Task 4 only if needed).

- [ ] **Step 1: Rewrite `tests/repo/ci.test.ts`.** Drop every `ci.yml` test (`ci runs on pull requests only…`, `ci gates are independent…`, `go job…`, `ci never runs e2e…`, `ci-ok needs…`, `rust job…`). Keep and adapt: e2e triggers/concurrency, journeys artifact upload, setup-bun action, SHA pins (now over `e2e.yml`, `pi-acp-release.yml`, all `.github/actions/*/action.yml`), browser action, release archives, no `E2E_MODEL_`. Add:
  - `"workflow set is e2e and pi-acp-release"` and `"no workflow runs on pull requests"` (spec *No pull request workflow yet*).
  - `"e2e jobs call task through the shared setup-task action"`: `playwright` runs `task e2e:playwright`, `journeys` runs `task e2e:journeys:replay`; both use `./.github/actions/setup-bun`, `./.github/actions/setup-task`, `./.github/actions/chrome-headless-shell` in that order before the `task` step (spec *CI job shape*: frozen install → browser checksum → replay).
  - `"e2e.yml inlines no command the Taskfile owns"`: no `run` matches `/\b(bun run|bun test|bunx|cargo|go) /`.
  - `"every job sets timeout-minutes"` across all workflows.
  - `"workflows default to read-only permissions"`: top-level `permissions` equals `{ contents: "read" }` in every workflow (spec *Pinned CI actions*).
  - `"setup-task pins Task 3.55.0"`: composite, `uses` `go-task/setup-task@<40-hex>`, `with.version === "3.55.0"`.
- [ ] **Step 2:** `bun test tests/repo/ci.test.ts` → FAIL.
- [ ] **Step 3:** Create `.github/actions/setup-task/action.yml` (`name: setup-task`, `description: Install the pinned go-task`, composite step per Global Constraints, `with: { version: 3.55.0, repo-token: ${{ github.token }} }`; re-resolve the `v2` SHA and record it in the commit message).
- [ ] **Step 4:** `git rm .github/workflows/ci.yml`. In `e2e.yml`: `playwright` steps → checkout, setup-bun, setup-task, chrome-headless-shell, `run: task e2e:playwright` (its `deps: [build:web]` replaces the separate build step; keep the comment that `binary.e2e.ts` needs the compiled server); `journeys` → checkout, setup-bun, setup-task, chrome-headless-shell, `run: task e2e:journeys:replay` (drop the step-level `CI` env; the task sets it), upload on failure unchanged.
- [ ] **Step 5:** `bun test tests/repo/ci.test.ts` → PASS; `actionlint` → clean; `task test:unit` → PASS.
- [ ] **Step 6: Commit** `ci: drop the pull request workflow and run e2e through task`.

## Task 4: pi-acp release hardening — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Hard
**Blocked by:** Task 3 (both edit `tests/repo/ci.test.ts`)

**Files:**
- Create: `scripts/release-preflight.sh`, `tests/repo/release-preflight.test.ts`
- Modify: `.github/workflows/pi-acp-release.yml`, `tests/repo/ci.test.ts`

**Interfaces:**
- Produces: `scripts/release-preflight.sh` contract.

- [ ] **Step 1: Write `tests/repo/release-preflight.test.ts`.** One helper `fixture({ tag, crateVersion, onMain, checkRuns })` builds a temp dir (`mkdtemp`): git repo (`git -c init.defaultBranch=main -c user.name=t -c user.email=t@t init/commit`, spawned with every `GIT_*` variable removed from the env so a hook's `GIT_DIR`/`GIT_INDEX_FILE` never leaks into the real repo), a minimal `Cargo.toml` with crate `pi-acp` at `crateVersion` plus `src/lib.rs`, `refs/remotes/origin/main` via `update-ref`, and a fake bin dir (written and awaited before any spawn, per the R3 rule) holding `gh` that logs its argv and prints the given check-runs JSON (`{"check_runs":[{"status","conclusion","completed_at"}]}`); the real `jq` filters it. Runs `bash <repo>/scripts/release-preflight.sh <tag> <sha>` with the scrubbed env, `PATH=<fake>:$PATH`, `GITHUB_OUTPUT` at a temp file. Cases:
  - `"accepts a verified stable tag"`: `pi-acp-v0.2.0`, one completed `success` → exit 0, output `prerelease=false`; the `gh` log contains `commits/<sha>/check-runs` and `check_name=e2e-ok`.
  - `"marks a suffixed tag as a pre-release"`: crate `0.2.0-rc.1`, tag `pi-acp-v0.2.0-rc.1` → `prerelease=true` (spec *Pre-release tag*).
  - `"rejects a malformed tag"`: `v0.2.0` → exit 1, stderr contains `tag-format`.
  - `"rejects a commit not on main"`: commit on a side branch → `on-main`.
  - `"rejects a tag that differs from the crate version"`: `pi-acp-v0.3.0` → `crate-version`.
  - `"rejects a missing, pending or failed e2e-ok"` (spec *Preflight rejects an unverified commit*): empty list; only `in_progress`; `failure`; an older `success` with a newer `failure` → each exits 1 with `e2e-ok`.
  - `"ignores git variables inherited from a hook"`: run the success case with `GIT_DIR=/nonexistent` set in the parent env → still exit 0.
- [ ] **Step 2: Extend `tests/repo/ci.test.ts`** `"release is tag-only, serialized and preflighted"` (spec *Release workflow shape*): `on.push.tags` = `["pi-acp-v*"]`, no `workflow_dispatch`/`pull_request`; `concurrency.group` = `release-${{ github.ref }}`, `cancel-in-progress: false`; `build.needs` contains `preflight`; preflight checkout `fetch-depth: 0` and runs `scripts/release-preflight.sh`; no build step mentions `cargo metadata`; release job text has no `softprops/action-gh-release`; its publish step sets `GH_TOKEN` and `GH_REPO`, lists releases including drafts (`gh release list --json tagName` filtered on the tag) and fails on a match before `gh release create … --draft --verify-tag`, passes `--prerelease` when `needs.preflight.outputs.prerelease == 'true'`, then runs `gh release edit … --draft=false` (spec *Existing release is not touched*, *Pre-release tag*); `preflight` permissions are `contents: read` + `checks: read`, `release` has `contents: write`. Replace the old `"release preflight requires a green e2e-ok…"` test.
- [ ] **Step 3:** `bun test tests/repo/release-preflight.test.ts tests/repo/ci.test.ts` → FAIL.
- [ ] **Step 4: Write `scripts/release-preflight.sh`** (`#!/usr/bin/env bash`, `set -euo pipefail`, header comment with usage and exit contract, one small function per check, `fail <check> <detail>` helper). Crate version via `cargo metadata --no-deps --format-version 1 | jq -r '.packages[] | select(.name=="pi-acp") | .version'`. `e2e-ok`: `gh api "repos/$GITHUB_REPOSITORY/commits/$sha/check-runs?check_name=e2e-ok" | jq -r '[.check_runs[] | select(.status=="completed")] | sort_by(.completed_at) | last | .conclusion // "missing"'`, must equal `success`. Output to `${GITHUB_OUTPUT:-/dev/stdout}`.
- [ ] **Step 5: Update `pi-acp-release.yml`.** Add `concurrency`; preflight: `permissions: { contents: read, checks: read }`, checkout `fetch-depth: 0`, `run: scripts/release-preflight.sh "$GITHUB_REF_NAME" "$GITHUB_SHA"` with `GH_TOKEN`, `outputs: prerelease` (no `version`: nothing consumes it; matches Contracts); build: remove the "tag matches crate version" step, add `retention-days: 7` to upload; `release` job: `needs: [preflight, build]`, `permissions: { contents: write }`, `timeout-minutes: 10`, download artifacts (no checkout), then one step with `env: { GH_TOKEN: ${{ github.token }}, GH_REPO: ${{ github.repository }}, PRERELEASE: ${{ needs.preflight.outputs.prerelease }} }`: fail if `gh release list --limit 100 --json tagName --jq '.[].tagName'` contains `$GITHUB_REF_NAME` (drafts included; recovery = delete the stray draft, documented in AGENTS.md); `flags=(); [ "$PRERELEASE" = true ] && flags+=(--prerelease)`; `gh release create "$GITHUB_REF_NAME" --draft --verify-tag --generate-notes "${flags[@]}" dist/pi-acp-*.tar.gz*`; `gh release edit "$GITHUB_REF_NAME" --draft=false`. Move top-level `permissions` to `contents: read`; add `timeout-minutes` to every job.
- [ ] **Step 6:** Tests from Step 3 → PASS; `actionlint`; `shellcheck scripts/release-preflight.sh` → clean; `task test:unit` → PASS.
- [ ] **Step 7: Commit** `ci(pi-acp): preflight tag, main ancestry, crate version and e2e-ok; publish via draft`.

## Task 5: Docs and spec wording — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4, 5.5
**Difficulty:** Easy
**Blocked by:** Task 1, Task 2, Task 3 (added: Step 5 runs `task check`, which runs `ci.test.ts`, and `rg` over `.github/`; both need Task 3)

**Files:**
- Modify: `tests/repo/agents-md.test.ts`, `AGENTS.md`, `README.md`, `packages/adapter-bun/README.md`, `packages/session-pool/README.md`, `scripts/check-web-structure.ts`, `tests/e2e/binary.e2e.ts`, `tests/e2e/support/port.ts`, `packages/references/src/server/item-source.types.test.ts`

**Interfaces:**
- Consumes: task names; `task setup`.

- [ ] **Step 1: Update `tests/repo/agents-md.test.ts`** `"names the commands"`: `bun install`, `task setup`, `task check`, `task lint`, `task lint:types`, `task lint:ts`, `task lint:format`, `task test`, `task test:unit`, `task build:web`, `go-task`, `lefthook`; `"documents the user-journey commands and rule"`: `task e2e:journeys:record`, `task e2e:journeys:replay`; new `"documents release recovery"`: contains `pi-acp-v` and `draft`. Add a README test in the same file: `README.md` contains `task setup`.
- [ ] **Step 2:** `bun test tests/repo/agents-md.test.ts` → FAIL.
- [ ] **Step 3: Rewrite `AGENTS.md` `## Commands`** around `task`: install (`bun install`; `brew install go-task lefthook` then `task setup`), `task check` with its steps, `task fmt`, `task dev:web`, e2e (`task e2e:playwright` with `LIVESPEC_E2E_PORT`, `task e2e:journeys:record -- --workers 1`, `task e2e:journeys:replay`), `task test:smoke`, hooks (pre-commit/pre-push; CI does not rerun them), and a `## Releasing pi-acp` note (bump the crate version in the PR, tag `pi-acp-vX.Y.Z` on the merged `main` commit after `e2e-ok`, recovery: delete a stray draft and re-run all jobs). Keep every other section. Add the setup line to `README.md`.
- [ ] **Step 4:** Rename mentions in the remaining files per design Decision 7.
- [ ] **Step 5:** `bun test tests/repo/agents-md.test.ts` → PASS; `task check` → exit 0; `rg -n 'bun run (check|typecheck|lint|format|test|build)' -g '!openspec/**' -g '!docs/design/**' -g '!scripts/design/**' -g '!node_modules'` → no hit.
- [ ] **Step 6:** Record task 5.5 (Purpose edits for `repo-scaffold` and `test-determinism`) in `apply.md` as a sync/archive follow-up; `/opsx-sync` or `/opsx-archive` does it, not this commit.
- [ ] **Step 7: Commit** `docs: document task commands, hooks and pi-acp release`.

---

## Task 6: Parallel unit tests — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4
**Difficulty:** Normal
**Blocked by:** Task 1, Task 5 (Task 5 is the last writer of the shared test files; one worktree)

**Files:**
- Create: `tests/repo/fixtures/determinism/own-web-build.fixture.ts` (or the fixture layout the guard file already uses)
- Modify: `tests/repo/test-determinism.test.ts`, `tests/repo/determinism-scan.ts` (if the scanners live there), `tests/repo/scripts.test.ts`, `Taskfile.yml` (`test:unit`), `tests/support/web-binary.ts`, `tests/web/executable.test.ts`, `tests/web/telemetry/bundle.test.ts`, `tests/web/live/idle-stream.test.ts`

**Interfaces:**
- Consumes: `build:web` task; `builtServerDir()` callers (`tests/web/live/idle-stream.test.ts`, `tests/web/telemetry/remote-trace.test.ts`, `tests/web/telemetry/remote-error.test.ts`).
- Produces: `builtServerDir(): Promise<string>` keeps its signature; it copies `apps/web/build/server` into a temp dir and throws `run \`task build:web\` first` when that file is missing.

- [ ] **Step 1:** Record the serial baseline: `bun test` once (foreground, bash timeout 900 s), note pass/skip/fail counts and wall time.
- [ ] **Step 2: Guard test.** Following the existing scanner pattern in `tests/repo/test-determinism.test.ts` (unit `describe` over fixture text + `repository rules` case), add `ownWebBuilds(text)` detecting `Bun.spawn`/`spawn` of `bun run --filter @livespec/web build`, `bun run --cwd apps/web build` or `vite build` in test files, and a repository rule `"R7: tests use the prepared web build"` over `tests/**`. Spec *Own web build in a test is refused*. Watch it fail on the three current files.
- [ ] **Step 3: Task shape test.** In `tests/repo/scripts.test.ts` add `"test:unit builds the web app once and runs in parallel"`: `test:unit.deps` contains `build:web` and `deps:node`; cmds text contains `bun test --parallel`. Watch it fail.
- [ ] **Step 4:** Update `Taskfile.yml` `test:unit`: `deps: [deps:node, build:web]`, cmd `bun test --parallel {{.CLI_ARGS}}`. `build:web` must not be re-run concurrently by another dep of the same umbrella (`test` runs `test:unit`, `test:rust`, `test:go`; only `test:unit` needs it).
- [ ] **Step 5:** Replace the build spawn in `tests/support/web-binary.ts` (`builtServerDir`), `tests/web/executable.test.ts` and `tests/web/telemetry/bundle.test.ts` `beforeAll` with: check `apps/web/build/server` exists (else throw the message above), then copy as today. Drop the now-unneeded 180 000 ms `beforeAll` timeouts and their `tests/repo/timeout-baseline.json` entries if the guard reports them stale.
- [ ] **Step 6:** In `tests/web/live/idle-stream.test.ts` change the three idle cases to `test.concurrent(...)`; keep `IDLE_MS`, every assertion and the per-case `launchServer()`.
- [ ] **Step 7:** Run guard + shape tests → PASS; `bun test tests/repo` → PASS.
- [ ] **Step 8:** Run `task test:unit` three times in a row in the foreground (bash timeout 900 s each, nothing else running), each green with the Step 1 pass count; record wall times. Then `task check` once → exit 0.
- [ ] **Step 9: Commit** `test: run unit tests in parallel workers on one prepared web build`.

---

## Task 7: Faster lint hook — implements 7

**Covers:** 7.1, 7.2, 7.3
**Difficulty:** Normal
**Blocked by:** Task 6 (same Taskfile and scripts.test.ts)

**Files:**
- Create: `tests/repo/fixtures/typecheck-error/tsconfig.json`, `tests/repo/fixtures/typecheck-error/bad.ts`
- Modify: `Taskfile.yml`, `.gitignore`, `tests/repo/scripts.test.ts`, `tests/repo/gitignore.test.ts`, `AGENTS.md`, `tests/repo/agents-md.test.ts` (only if names it asserts change)

**Interfaces:**
- Produces: tasks `lint:types:root`, `lint:types:design`, `lint:types:pi-acp`, `lint:types:web` (contract table).

- [ ] **Step 1: Tests first.** In `tests/repo/scripts.test.ts`: `lint:types.deps` = the four leaves, `failfast: true`; `lint:types:root|design|pi-acp` cmds are `bun check --no-script -p <project>` (`.`, `scripts/design`, `crates/pi-acp`); `lint:types:web` runs `bun run --cwd apps/web typecheck`; each leaf and `build:web` has `sources` containing `bun.lock` and the tsconfig path(s) it reads plus its project glob; `test:unit` cmd contains `--timings .task/bun-test-timings.json --update-timings`. Spawn `bun check --no-script -p tests/repo/fixtures/typecheck-error` and expect non-zero exit naming `bad.ts` (spec *Type error fails the fast check*). In `tests/repo/gitignore.test.ts` assert `.task/x` is ignored. Exclude the fixture from the root tsconfig/oxlint/oxfmt if they would pick it up. Watch them fail.
- [ ] **Step 2: Taskfile.** Per design Decision 10. Root project `sources`: `tsconfig.json`, every tsconfig it extends, `packages/**/*.ts`, `apps/web/src/**/*.ts`, `tests/**/*.ts`, `e2e/**/*.ts`, `*.ts`, `bun.lock` (derive the real list from `tsconfig.json` `include`); design: `scripts/design/**`; pi-acp: `crates/pi-acp/tsconfig.json`, `crates/pi-acp/extension/**`; web: `apps/web/src/**`, `apps/web/*.{ts,js,json}`, `packages/**/*.ts`, `bun.lock`. `build:web` `sources` = web sources + `packages/adapter-bun/**`, `generates: [apps/web/build/server]`. `test:unit` gets the timings flags. `.gitignore`: add `.task/`.
- [ ] **Step 3:** `AGENTS.md` step list: `task lint:types` → `bun check` for root, `scripts/design`, pi-acp, plus `svelte-check` for `apps/web`.
- [ ] **Step 4:** Tests from Step 1 → PASS; `bun test tests/repo` → PASS.
- [ ] **Step 5: Measure** (foreground, one at a time): `task lint` with no change (twice: cold then warm), after touching one `packages/*/src/*.ts`, after touching one `docs/*.md`; `task test:unit` twice (second run reads timings), each green with the Task 6 pass count; `task check` once → exit 0. Record wall times in the report.
- [ ] **Step 6: Commit** `build: type check with bun check and skip unchanged lint leaves`.

---

## Task 8: Worker cap for parallel unit tests — implements 8

**Covers:** 8.1, 8.2, 8.3
**Difficulty:** Easy
**Blocked by:** Task 7 (same Taskfile and scripts.test.ts)

**Files:**
- Modify: `Taskfile.yml` (`test:unit`), `tests/repo/scripts.test.ts`, `AGENTS.md`

- [ ] **Step 1:** In `tests/repo/scripts.test.ts` update "test:unit builds the web app once and runs in parallel": cmd contains `bun test --parallel={{.TEST_WORKERS}}` and no `--parallel ` / `--parallel$`; `test:unit.vars.TEST_WORKERS.sh` references `LIVESPEC_TEST_WORKERS` and `_NPROCESSORS_ONLN`; spawning `task --dry test:unit LIVESPEC_TEST_WORKERS=3` prints `--parallel=3`. Watch it fail.
- [ ] **Step 2:** `Taskfile.yml` `test:unit`: `vars: { TEST_WORKERS: { sh: 'n="${LIVESPEC_TEST_WORKERS:-$(( $(getconf _NPROCESSORS_ONLN) / 2 ))}"; [ "$n" -ge 1 ] 2>/dev/null || n=1; echo "$n"' } }`; cmd `bun test --parallel={{.TEST_WORKERS}} --timings .task/bun-test-timings.json --update-timings {{.CLI_ARGS}}`. `AGENTS.md`: one line under `task test` naming `LIVESPEC_TEST_WORKERS` (default half the cores).
- [ ] **Step 3:** `bun test tests/repo/scripts.test.ts` → PASS.
- [ ] **Step 4:** Busy-machine run: one command that starts one `yes > /dev/null` per online core with a `trap` that kills them on exit, then runs `task test:unit` in the foreground; expect exit 0 and the serial pass count. Then `task check` once → exit 0.
- [ ] **Step 5: Commit** `build: cap parallel test workers at half the cores`.

---

## Task 9: Hook-safe test environment — implements 9

**Covers:** 9.1, 9.2, 9.3
**Difficulty:** Normal
**Blocked by:** Task 8 (same Taskfile and scripts.test.ts)

**Files:**
- Create: `scripts/without-git-env.sh`, `tests/repo/hook-env.test.ts`, R8 fixtures under the existing determinism fixture layout
- Modify: `Taskfile.yml` (`test:unit`, `test:rust`, `test:go`, `test:macos`), `tests/repo/scripts.test.ts`, `tests/repo/determinism-scan.ts`, `tests/repo/test-determinism.test.ts`, `packages/repo-git/test/support/temp.ts`, `packages/repo-git/test/support/http-git-server.ts`, `packages/repo-git/test/acceptance.e2e.test.ts`

- [ ] **Step 1: Canary test** `tests/repo/hook-env.test.ts` "test tasks leave the hook's repository alone": build a canary repo in a temp dir (scrubbed env: `GIT_*` removed, `-c commit.gpgsign=false`, one commit); snapshot `config` text, `git for-each-ref` output, `index` bytes hash and the file list; spawn `task test:unit -- packages/repo-git/test/git-cli.test.ts` from the repo root with `GIT_DIR=<canary>/.git`, `GIT_INDEX_FILE=<canary>/.git/index`, `GIT_WORK_TREE=<canary>`, `LIVESPEC_TEST_WORKERS=1`; expect exit 0 and an identical snapshot. Before the fix this must fail (the canary gets `core.bare=true` or a seed commit). Mark `// timeout: <reason>` if it needs more than 5 s (it runs one git test file).
- [ ] **Step 2: Shape test** in `scripts.test.ts`: the cmds of `test:unit`, `test:rust`, `test:go`, `test:macos` start with `scripts/without-git-env.sh `.
- [ ] **Step 3: R8** in `determinism-scan.ts` `gitEnvLeaks(text)`: a `spawn`/`spawnSync`/`Bun.spawn(Sync)` of `["git", …]` whose `env` contains `...process.env` without `withoutGitEnv(` in the same call; fixtures: positive (current `gitSync` shape), negative (`withoutGitEnv({ ...process.env, ...env })`), negative (no `process.env`). Repository rule "R8: git spawns in tests drop hook variables" over `packages/**/test/**` and `tests/**`.
- [ ] **Step 4:** Run Steps 1–3 → FAIL.
- [ ] **Step 5:** `scripts/without-git-env.sh`: `#!/usr/bin/env bash`, `set -euo pipefail`, header comment (why: hooks export `GIT_*`), build `unset_args` from `compgen -e | grep '^GIT_'`, `exec env "${unset_args[@]}" "$@"`. Taskfile: prefix the four test commands. `temp.ts`: `export function withoutGitEnv(env: Record<string, string | undefined>): Record<string, string>` returning a copy without `GIT_*` keys and undefined values; use it in `gitSync`, `headOf`, the acceptance push.
- [ ] **Step 6:** Steps 1–3 → PASS; `shellcheck scripts/without-git-env.sh`; `bun test tests/repo` → PASS.
- [ ] **Step 7:** `rm -rf .task && task check` → exit 0. Then a real hook run: from the worktree, `git -c core.hooksPath=<lefthook hooks dir> push --dry-run origin HEAD:refs/heads/hook-env-probe` is not allowed (network); instead run `GIT_DIR="$(git rev-parse --git-dir)" GIT_INDEX_FILE="$(git rev-parse --git-path index)" lefthook run pre-push` and assert `.git/config` hash, `git rev-parse HEAD` and `git status --porcelain` are unchanged before/after.
- [ ] **Step 8: Commit** `fix(tests): test tasks drop the git hook environment`.

---

## Scenario → test

**ci-pipeline**
- Pre-push tests leave the pushing repository alone → `hook-env.test.ts` "test tasks leave the hook's repository alone" + Task 9 Step 7 hook run
- Git helper drops inherited git variables → `test-determinism.test.ts` R8 + `gitEnvLeaks` fixtures
- Type error fails the fast check → `scripts.test.ts` spawn of `bun check` on `tests/repo/fixtures/typecheck-error`
- Unchanged leaf is skipped → Task 7 Step 5 warm `task lint` run
- Sources are guarded → `scripts.test.ts` sources assertions + `gitignore.test.ts` `.task/`
- Parallel run passes → Task 6 Step 8 (three consecutive green `task test:unit` runs, same count as serial)
- Parallel run passes on a busy machine → Task 8 Step 4 (busy-machine run)
- Worker count can be overridden → `scripts.test.ts` `task --dry test:unit LIVESPEC_TEST_WORKERS=3` prints `--parallel=3`
- Unit task shape is guarded → `scripts.test.ts` "test:unit builds the web app once and runs in parallel"
- Grouped tasks are listed → manual `task --list` in Task 1 Step 7; names guarded by `scripts.test.ts` "Taskfile declares the grouped tasks"
- Umbrella runs its group → `scripts.test.ts` "a failing leaf fails its umbrella and is named"
- Taskfile shape is guarded → `scripts.test.ts` (all tests) + `ci.test.ts` "e2e.yml inlines no command the Taskfile owns"
- Leaves are callable on their own → manual `task lint:rust` in Task 1 Step 7; `scripts.test.ts` leaf existence
- Other OS has no OS-specific task → `scripts.test.ts` "test:os succeeds on other OSes" (`OS_OVERRIDE=linux`)
- No OS-specific tests yet → manual `task test:os` in Task 1 Step 7; `scripts.test.ts` "test:macos runs only on darwin"
- Push runs the tests → manual in Task 2 Step 5
- Commit runs lint → manual in Task 2 Step 5
- Unformatted file is fixed on commit → manual in Task 2 Step 5; order guarded by `hooks.test.ts`
- Hook shape is guarded → `hooks.test.ts` "hooks run the local gate"
- No pull request workflow yet → `ci.test.ts` "workflow set is e2e and pi-acp-release", "no workflow runs on pull requests"
- Merge to main runs e2e → `ci.test.ts` e2e trigger test; first `e2e-ok` run on `main` after merge
- E2E workflow shape → `ci.test.ts` "e2e jobs call task through the shared setup-task action" + e2e trigger/`e2e-ok` tests
- Actions are SHA-pinned → `ci.test.ts` SHA-pin test

**pi-acp**
- Tagged release → next real `pi-acp-v*` release (not run by this change); shape by `ci.test.ts` "release archives pack the Go bridge"
- Preflight rejects an unverified commit → `release-preflight.test.ts` reject cases
- Pre-release tag → `release-preflight.test.ts` "marks a suffixed tag as a pre-release" + `ci.test.ts` `--prerelease` wiring
- Existing release is not touched → `ci.test.ts` "release is tag-only, serialized and preflighted" (view-before-create guard)
- Release workflow shape → `ci.test.ts` "release is tag-only, serialized and preflighted" (+ "every job sets timeout-minutes")

**repo-scaffold**
- Clean clone passes check / Any failing step fails check / Later steps do not run after a failure → `scripts.test.ts` "check runs lint, test and build:web in order" + manual Task 1 Step 7
- No root package scripts → `scripts.test.ts` "root package.json declares no scripts"
- AGENTS.md names the commands / layout and conventions / Flaky test rule → `agents-md.test.ts`
- Type error, Unchecked index access, Svelte warning fails typecheck; Sample package test runs; Failing test fails the run; Lint error fails lint; Unformatted file fails format check; Docs and license are not format-checked; Generated and local files stay untracked; Example env file is not ignored; Remote file … (6 scenarios); Default port; Port override; Invalid port; No hardcoded origin in Playwright tests; Two worktrees run Playwright at the same time; AGENTS.md names the port variable → existing tests, unchanged (command rename only; `scripts.test.ts` "warnings fail lint…", "typecheck covers…", `gitignore.test.ts`, `remote-files.test.ts`, `e2e-port.test.ts`, `agents-md.test.ts`)

**user-journeys**
- CI job shape → `ci.test.ts` "e2e jobs call task through the shared setup-task action" + journeys artifact test + no `E2E_MODEL_` test
- CI job passes without a secret → first `e2e-ok` run on `main` after merge
- Convention documented → `agents-md.test.ts` "documents the user-journey commands and rule"
- Journey names a living scenario; Journey of an active change; Actions through the agent…; All initial journeys recorded; Cache committed, output ignored; Pinned dependencies; Identity keeps the recorded cache key; Two worktrees replay at the same time; Missing cache entry in replay; Replay without a model → existing tests, unchanged (rename only; `journeys.test.ts`, `gitignore.test.ts`, replay run in `e2e.yml`)

**test-determinism (added scenario)**
- Own web build in a test is refused → `test-determinism.test.ts` "R7: tests use the prepared web build" + `ownWebBuilds` fixture cases

**Rename-only capabilities** (`adapter-bun-fork`, `domain-contracts`, `orchestrator`, `requests`, `skill-library`, `test-determinism`, `ui-shell-dialogs`, `usage-metrics`, `verify-runner`, `workflow-packs`) → every scenario keeps its existing test unchanged; only the command name in the WHEN line changed, and those tests run under `task test:unit` (= `bun test`).
