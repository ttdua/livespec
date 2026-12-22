# Verification Report

**Change**: `optimize-ci-cd`
**Verified at**: `2026-12-22 08:42`
**Iteration**: `5`
**Verifier**: parent session (fresh `task check`, hook runs, structural checks) + `superspec.verifier` (independent requirement, scenario and contract evidence, read-only)

---

## 1. Structural Validation (`openspec validate optimize-ci-cd`)

- [x] The command passes for this change

**Result**:

```text
$ openspec validate optimize-ci-cd --strict   (cwd: worktree)
Change 'optimize-ci-cd' is valid
exit=0
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked, or each open box has a recorded reason

`openspec instructions apply` progress: 32 of 33 complete (Task 9 added in iteration 5).

| Open task | Reason | Blocks archive? |
|---|---|---|
| 5.5 Edit the Purpose lines of `openspec/specs/repo-scaffold/spec.md` and `openspec/specs/test-determinism/spec.md` | Delta specs cannot modify a Purpose section; by design this is done by hand during `/opsx-sync` or `/opsx-archive` (design.md Risks, apply.md Remaining) | Yes — must be done during archive |

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- [x] REMOVED: evidence the baseline behavior is gone
- [x] RENAMED: not applicable (no RENAMED operations)

| Requirement | Operation | Status | Evidence (file:line) or reason |
|---|---|---|---|
| ci-pipeline / Task command surface | ADDED | Pass | `Taskfile.yml:4-6` (strict `set`, `silent`, `output: prefixed`); every task has `desc`/`internal` (`tests/repo/scripts.test.ts` "every task has a desc or is internal") |
| ci-pipeline / Grouped task names | ADDED | Pass | `task --list` lists all umbrellas and leaves; `scripts.test.ts` "Taskfile declares the grouped tasks" |
| ci-pipeline / Hook-safe test environment | ADDED | Pass | `scripts/without-git-env.sh`, used by every `test:*` command in `Taskfile.yml`; `withoutGitEnv` in `packages/repo-git/test/support/temp.ts`; canary run with `GIT_DIR`, `GIT_INDEX_FILE` and `GIT_WORK_TREE` left the canary and the real repository unchanged |
| ci-pipeline / Test worker cap | ADDED | Pass | `Taskfile.yml` `test:unit` `vars.TEST_WORKERS` (`$LIVESPEC_TEST_WORKERS` or half of `getconf _NPROCESSORS_ONLN`, min 1), cmd `bun test --parallel={{.TEST_WORKERS}}`; `task --dry --verbose test:unit` prints `--parallel=5` (10 cores), `=3` with `LIVESPEC_TEST_WORKERS=3`, `=1` with `abc` |
| ci-pipeline / Parallel unit tests | ADDED | Pass | `Taskfile.yml:173-177` (`deps: [deps:node, build:web]`, `bun test --parallel …`); `build:web` `run: once`; fresh `task check` below ran it green |
| ci-pipeline / Fast type check | ADDED | Pass | `Taskfile.yml:61-139` (`bun check --no-script -p .`, `scripts/design`, `crates/pi-acp`; `svelte-check` leaf); fresh run: "No type errors in 2,354 files [1246.77ms]", "svelte-check found 0 errors and 0 warnings" |
| ci-pipeline / Skipped when unchanged | ADDED | Pass | `sources` on the four `lint:types:*` leaves and `build:web` incl. `bun.lock`, `Taskfile.yml`, `package.json`; `.task/` in `.gitignore` |
| ci-pipeline / OS-specific tests | ADDED | Pass | `Taskfile.yml:190-205`; `task --dry test:os OS_OVERRIDE=linux` exit 0 |
| ci-pipeline / Local git hooks | ADDED | Pass | `lefthook.yml:3-21`; `AGENTS.md:7,20`, `README.md:7` (install + `task setup`); hook runs in this verify (section 4) |
| ci-pipeline / Pull request workflow | ADDED | Pass | `.github/workflows/` holds only `e2e.yml`, `pi-acp-release.yml`; `git grep pull_request -- .github` empty |
| ci-pipeline / E2E after merge | ADDED | Pass | `.github/workflows/e2e.yml:3-6,16-55` (task calls via `./.github/actions/setup-task`, `e2e-ok` `always()`) |
| ci-pipeline / Pinned CI actions | ADDED | Pass | SHA pins in every workflow and composite; `timeout-minutes` on every job; top-level `permissions: contents: read`; `actionlint` exit 0 |
| repo-scaffold / Single quality command | MODIFIED | Pass | `Taskfile.yml:19-24` sequential `check`; root `package.json` has no `scripts` |
| repo-scaffold / Contributor conventions | MODIFIED | Pass | `AGENTS.md` Commands section (`task setup`, `task check` steps); `tests/repo/agents-md.test.ts` |
| repo-scaffold / Strict TypeScript, Package tests, Lint and format, Remote file conventions, Playwright test server port, Test server ports documented | MODIFIED (rename) | Pass | named commands exist as tasks with the same commands (`lint:types`, `test:unit`, `lint:ts`, `lint:format`, `e2e:playwright`) |
| repo-scaffold / Continuous integration | REMOVED | Pass | baseline `.github/workflows/ci.yml` (existed at `6834b858`, ran lint/unit/build/rust/go on every PR) is deleted; no workflow runs `bun run check` or `task check` |
| user-journeys / CI replay gate | MODIFIED | Pass | `e2e.yml:27-42` `journeys` job: setup-bun → setup-task → chrome-headless-shell → `task e2e:journeys:replay`, failure-only artifact upload; no `E2E_MODEL_` |
| user-journeys / other renamed commands | MODIFIED (rename) | Pass | `Taskfile.yml` `e2e:journeys:record`, `e2e:journeys:replay` (`CI: "1"`, `e2e:data` first) |
| pi-acp / Release binaries | MODIFIED | Pass | `.github/workflows/pi-acp-release.yml:11-20` (tag-only, non-cancelling concurrency), `:28-46` preflight (`checks: read`, `fetch-depth: 0`), `:49` build needs preflight, `:180-196` draft-aware guard → `--draft --verify-tag` → `--draft=false`; `scripts/release-preflight.sh:11-55`; `shellcheck` exit 0 |
| test-determinism / Test determinism guards | MODIFIED | Pass | R7 `tests/repo/test-determinism.test.ts:375` + `ownWebBuilds` in `tests/repo/determinism-scan.ts` |
| adapter-bun-fork, domain-contracts, orchestrator, requests, skill-library, ui-shell-dialogs, usage-metrics, verify-runner, workflow-packs | MODIFIED (rename) | Pass | wording only (`bun run test` → `task test:unit`, `bun run check` → `task check`, `bun run build` → `task build:web`); tasks exist with the same commands; tests ran green in the fresh run |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test or a recorded check
- [x] The project test command was run fresh in this step

**Test command**: `rm -rf .task && task check` (cwd: worktree; checksum cache cleared so no leaf is skipped; load average 7.8, no outside build)
**Result, iteration 5** (code of `e53c661c`, load 34-37): exit 0 in 218 s; `test:unit` 8042 pass, 4 skip, 0 fail; `test:rust` 259 passed; real `.git/config` and HEAD unchanged. `actionlint` and `shellcheck` were clean on `c0917728`; no workflow or script changed since.

**Result, iteration 4**: exit 0 in 190 s — `test:unit` 8036 pass, 4 skip, 0 fail (8040 tests, 847 files); `test:rust` 259 passed, 0 failed; `test:go` ok; `lint:types` 0 errors; `build:web` ok.

Busy-machine run (iteration 4; that scenario has since been removed): one `yes > /dev/null` per online core (10) beside `task test:unit` → exit 0 in 136 s, 8036 pass, 0 fail, load average 69 at the end.

Code is unchanged since these runs (`git diff --name-only caa6624d..HEAD -- . ':!openspec'` is empty); `openspec validate --strict`, `actionlint`, `shellcheck` re-run green on HEAD.

Earlier in this iteration: the first finalize `task check` (before the worker cap) failed 6 tests by timeout at load average 41 caused by an unrelated cargo build; the same 3 files passed 44/44 alone. Root cause: one test worker per core starves spawned git/cargo/server processes (shared-resource class). Fixed by the worker cap; CPU independence of the affected tests is tracked in #272.

Additional fresh checks in this run:

- `actionlint` exit 0; `shellcheck scripts/release-preflight.sh` exit 0.
- *Commit runs lint*: staged a file with `x: any`, `git commit` → exit 1, `[lint:ts] … typescript(no-explicit-any)`, HEAD unchanged.
- *Unformatted file is fixed on commit*: staged `export const   y  =  2`, `git commit` → exit 0, committed content `export const y = 2;` (scratch commit reset afterwards).
- *Push runs the tests*: added a failing `expect(1).toBe(2)` test, `lefthook run pre-push` → exit 1 naming the test.

| Scenario | Test |
|---|---|
| ci-pipeline / Grouped tasks are listed | `task --list` (verifier run) + `scripts.test.ts` "Taskfile declares the grouped tasks" |
| ci-pipeline / Umbrella runs its group | `scripts.test.ts` "a failing leaf fails its umbrella and is named" |
| ci-pipeline / Taskfile shape is guarded | `scripts.test.ts` + `ci.test.ts` "e2e.yml inlines no command the Taskfile owns" |
| ci-pipeline / Leaves are callable on their own | `task --dry lint:rust` + leaf assertions |
| ci-pipeline / Parallel run passes | fresh `task check` (this run) + three consecutive runs recorded in apply.md iteration 2 |
| ci-pipeline / Pre-push tests leave the pushing repository alone | `hook-env.test.ts` |
| ci-pipeline / Git helper drops inherited git variables | `test-determinism.test.ts` R8 |
| ci-pipeline / Worker count can be overridden | `scripts.test.ts` "test workers default to half the cores and can be overridden" |
| ci-pipeline / Unit task shape is guarded | `scripts.test.ts` "test:unit builds the web app once and runs in parallel" |
| ci-pipeline / Type error fails the fast check | `scripts.test.ts` spawn of `bun check` on `tests/repo/fixtures/typecheck-error` |
| ci-pipeline / Unchanged leaf is skipped | recorded in apply.md iteration 3 (second `task lint:types` fully skipped) |
| ci-pipeline / Sources are guarded | `scripts.test.ts` "skippable leaves declare complete sources" + `gitignore.test.ts` `.task/` |
| ci-pipeline / Other OS has no OS-specific task | `scripts.test.ts` "test:os succeeds on other OSes" |
| ci-pipeline / No OS-specific tests yet | `scripts.test.ts` "test:macos runs only on darwin" + `task test:os` |
| ci-pipeline / Push runs the tests | fresh `lefthook run pre-push` with a failing test (this run) |
| ci-pipeline / Unformatted file is fixed on commit | fresh scratch commit (this run) |
| ci-pipeline / Commit runs lint | fresh scratch commit (this run) |
| ci-pipeline / Hook shape is guarded | `hooks.test.ts` "hooks run the local gate" |
| ci-pipeline / No pull request workflow yet | `ci.test.ts` "workflow set is e2e and pi-acp-release", "no workflow runs on pull requests" |
| ci-pipeline / Merge to main runs e2e | Not verified — needs a push to `main` (first post-merge run); shape covered by `ci.test.ts` |
| ci-pipeline / E2E workflow shape | `ci.test.ts` e2e trigger, task-call and `e2e-ok` tests |
| ci-pipeline / Actions are SHA-pinned | `ci.test.ts` SHA-pin test |
| pi-acp / Tagged release | Not verified — needs a real `pi-acp-v*` tag; archive contents covered by `ci.test.ts` "release archives pack the Go bridge" |
| pi-acp / Preflight rejects an unverified commit | `release-preflight.test.ts` reject cases |
| pi-acp / Pre-release tag | `release-preflight.test.ts` + `ci.test.ts` `--prerelease` wiring |
| pi-acp / Existing release is not touched | `ci.test.ts` "release is tag-only, serialized and preflighted" |
| pi-acp / Release workflow shape | `ci.test.ts` same test + timeout/permission tests |
| repo-scaffold / Clean clone passes check, Any failing step fails check, Later steps do not run after a failure | `scripts.test.ts` "check runs lint, test and build:web in order" + fresh `task check` |
| repo-scaffold / No root package scripts | `scripts.test.ts` "root package.json declares no scripts" |
| repo-scaffold / AGENTS.md scenarios | `agents-md.test.ts` |
| repo-scaffold / other renamed scenarios | existing tests (`gitignore.test.ts`, `remote-files.test.ts`, `e2e-port.test.ts`, typecheck via `lint:types`), green in the fresh run |
| user-journeys / CI job shape | `ci.test.ts` journeys job tests |
| user-journeys / CI job passes without a secret | Not verified — needs the first `e2e.yml` run on `main`; no `E2E_MODEL_` guarded by `ci.test.ts` |
| user-journeys / Convention documented | `agents-md.test.ts` "documents the user-journey commands and rule" |
| user-journeys / other renamed scenarios | `journeys.test.ts`, `gitignore.test.ts`, green in the fresh run |
| test-determinism / Own web build in a test is refused | `test-determinism.test.ts` R7 + `ownWebBuilds` cases |
| test-determinism / other renamed scenarios and rename-only capabilities | existing tests, green in the fresh run |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

| Contract | Result | Files compared |
|---|---|---|
| `Taskfile.yml` task names | Matched | `Taskfile.yml`, `task --list` |
| root `package.json` `scripts` (removed) | Matched | `package.json` |
| `lefthook.yml` | Matched (plus `skip: [merge, rebase]` from Task 2) | `lefthook.yml` |
| `.github/actions/setup-task` | Matched (SHA `a00fbb05…` = tag `v2`, Task `3.55.0`) | `.github/actions/setup-task/action.yml` |
| `scripts/release-preflight.sh` | Matched (args, env, four checks, output, failure format) | `scripts/release-preflight.sh` |
| `pi-acp-release.yml` jobs | Matched with deviation (only `prerelease` output) | `.github/workflows/pi-acp-release.yml`, apply.md |
| `.github/workflows/ci.yml` (deleted) | Matched | `.github/workflows/` |
| `lint:types:*` leaves | Matched with deviation | `Taskfile.yml:61-139`, apply.md |
| `test:unit` task | Matched with deviation (`--timings` flags per Decision 10; `--parallel={{.TEST_WORKERS}}` per Decision 11) | `Taskfile.yml` `test:unit`, apply.md |
| `builtServerDir()` | Matched with deviation (no build, throws when missing) | `tests/support/web-binary.ts:12-18`, apply.md |
| `test:os` | Matched with deviation (shell `case`) | `Taskfile.yml:190-199`, apply.md |

**Drift warnings** (non-blocking):

None. (The iteration 3 drift in design.md Decision 1 was fixed in `3b5c9ea6`.)

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean (`git status --porcelain` → 0 lines after removing the verify scratch files)

**Commit range**: `6834b858..e53c661c` (before this receipt)

---

## Issues

**CRITICAL**: none.

**WARNING**

1. Not verified until after merge: *Merge to main runs e2e*, *CI job passes without a secret* (first `e2e.yml` run on `main`) and *Tagged release* (next `pi-acp-v*` tag). Recommendation: after the squash merge, watch the `e2e` run and confirm `e2e-ok` is green; on the next pi-acp release, confirm the release has four archives and their `.sha256` files.
2. Heavy outside load may still time out a test. Accepted: passing under heavy load is not a requirement (design Decision 13). Re-run when the machine is less busy; #272 keeps the evidence.
3. Task 5.5 is open by design. Recommendation: during `/opsx-archive`, edit the Purpose lines of `openspec/specs/repo-scaffold/spec.md` (single `task check` gate; CI moved to `ci-pipeline`) and `openspec/specs/test-determinism/spec.md` (`task test:unit`), then tick 5.5.

**SUGGESTION**

1. `scripts/design/briefs.ts:29-30` (and the generated `docs/design/workbench/04-change-briefs.md:37-38`) still describe "GitHub Actions CI running `bun run check` on pull requests and `main`". They are historical briefs, excluded from the rename on purpose (design Decision 7). Recommendation: leave them as history, or add a one-line note in a later docs change; no action in this change.

---

## Overall Decision

- [ ] PASS
- [x] PASS_WITH_WARNINGS: no CRITICAL issues; fresh `task check` is green; three scenarios can only be checked after merge or on the next release, heavy outside load may still time out a test, which is accepted (design Decision 13), and task 5.5 is deliberately left for archive.
- [ ] FAIL

**Next step**:

Run `/opsx-continue` in the worktree to create the finalize artifact, then `/opsx-archive` (do task 5.5 there).
