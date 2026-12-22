# Verification Report

**Change**: `upgrade-bun-1-5`
**Verified at**: `2026-12-22 19:38`
**Iteration**: `2`
**Verifier**: parent session (fresh gate, e2e, clean clone, hooks, Linux container) + `superspec.verifier` (independent requirement, scenario and contract evidence, read-only)

**Outcome**: `PASS_WITH_WARNINGS`

Iteration 2 adds one test, one scenario and receipt text; no product file changed since iteration 1. Structure, tasks, the test command and the new scenario were run again on `7c382afa`. The e2e suites, the clean-clone, hook and Linux checks and the file evidence are from iteration 1, on `46fa64c6`, the same day. All ran with Bun 1.5.0, in the worktree unless noted. "Clone" is a temporary `git clone` of that commit.

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

**Result**:

```text
$ openspec validate upgrade-bun-1-5
Change 'upgrade-bun-1-5' is valid
exit 0
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked, or each open box has a recorded reason

`openspec instructions apply`: 30 of 30 complete, state `all_done`.

| Open task | Reason | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- [x] REMOVED: not applicable (no REMOVED operations)
- [x] RENAMED: not applicable (no RENAMED operations)

| Requirement | Operation | Status | Evidence (file:line) or reason |
|---|---|---|---|
| repo-scaffold / Bun workspace layout | MODIFIED | Pass | `package.json:50-53` |
| repo-scaffold / Pinned core versions | MODIFIED | Pass | `package.json:43-47`, `tests/repo/helpers.ts:60` |
| repo-scaffold / Strict TypeScript | MODIFIED | Pass | `tsconfig.json:4,26`, `scripts/design/tsconfig.json`, `apps/web/tsconfig.check.json` |
| repo-scaffold / Lint and format | MODIFIED | Pass | `Taskfile.yml:61,165,172`, `.oxlintrc.json`, `.oxfmtrc.json`, `apps/web/src/svelte-shim.d.ts` |
| ci-pipeline / Fast type check | MODIFIED | Pass | `Taskfile.yml:80-159`, `apps/web/package.json:16` |
| ci-pipeline / Local git hooks | MODIFIED | Pass | `lefthook.yml`, `Taskfile.yml` `setup` |
| adapter-bun-fork / Vendored adapter package | MODIFIED | Pass | `packages/adapter-bun/package.json`, `LICENSE` |
| adapter-bun-fork / Application-owned entry | MODIFIED | Pass | `packages/adapter-bun/index.js:168,182-198`, `src/entry.js:1-14` |
| adapter-bun-fork / Single executable with embedded assets | MODIFIED | Pass | `packages/adapter-bun/index.js:130-154`; `compile.js` is gone |
| adapter-bun-fork / Documented divergence from upstream | MODIFIED | Pass | `packages/adapter-bun/README.md:61-114` |
| adapter-bun-fork / Web application served through the fork | MODIFIED | Pass | `apps/web/vite.config.ts:35-45` |
| test-determinism / Test determinism guards | MODIFIED | Pass | `tests/repo/determinism-scan.ts:332-350`, `tests/support/web-binary.ts:15-22`, `tests/repo/hook-env.test.ts:72` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test, or to a manual check that was run in this step
- [x] The project test command was run fresh in this step

**Test command**: `rm -rf .task && task check`
**Result** (on `7c382afa`): exit 0. Unit: 8064 pass, 4 skip, 0 fail (8068 tests in 851 files). Rust: 259 pass, 0 fail. Go: pass.

Run in iteration 1, on a binary built from the same sources (builds are not byte-identical, so the hash differs):

- `task e2e:playwright`: exit 0, 172 passed
- `task e2e:journeys:replay`: exit 0, 175 tests in 26 files, 220 replayed

**Scenarios without a full automated test, exercised by hand in this step**

| Scenario | Check | Result |
|---|---|---|
| Clean clone installs | Clone, `bun install --frozen-lockfile` | exit 0, `bun.lock` unchanged |
| Lockfile drift fails install | Clone, one version changed in `package.json` | exit 1, "lockfile is frozen" |
| Lint result does not depend on an earlier typecheck | Clone, right after install: `task lint:ts`, `task --force lint:types`, `task lint:ts` | exit 0 three times |
| Design script type error fails typecheck | Clone, broken file in `scripts/design`, `task lint:types:design` | non-zero, names the file |
| Unchecked index access fails typecheck | Clone, broken file in `packages/sample`, `task lint:types:root` | non-zero, names the file |
| Lint error fails lint | Clone, `debugger;` in a `.ts` file, `task lint:ts` | non-zero |
| Unformatted file fails format check (JSON) | Clone, `task lint:format` | non-zero, names the file |
| Type error, Svelte warning, web check on TypeScript 7.1 | Clone, broken `ProjectList.svelte`, `task lint:types:web` | non-zero, names TypeScript 7.1.2, 2 errors and 1 warning |
| Commit runs lint | Clone with hooks, `git commit` of a `debugger;` line | refused |
| Unformatted file is fixed on commit | Clone with hooks, `git commit` | succeeds, committed file is formatted |
| Push runs the tests | Clone with hooks, `git push` to a temporary bare repository with a failing test | refused, failing test named, nothing pushed |
| Upstream diff is reproducible | README recipe against the 1.0.4 tarball, integrity checked | lists exactly the six documented files |

**Scenarios with automated tests** (names checked by the verifier)

| Scenario group | Test |
|---|---|
| Workspaces, Bun version, single lockfile | `tests/repo/workspace.test.ts` |
| Core versions, exact versions, ranged alias, no oxc packages | `tests/repo/versions.test.ts` |
| Type error, full checks only | `tests/repo/scripts.test.ts` |
| Svelte warning, missing component, unchecked index, TypeScript 7.1 | `tests/repo/web-typecheck.test.ts` |
| Lint error, component script, every configured rule runs | `tests/repo/lint-rules.test.ts` |
| Format scope (TypeScript, docs, license, component) | `tests/repo/format-scope.test.ts` |
| Hook shape | `tests/repo/hooks.test.ts` |
| Entry receives handler and routes | `packages/adapter-bun/test/entry.test.ts` |
| Public origin (six scenarios) | `packages/adapter-bun/test/handler.test.ts` |
| Without an entry, missing entry | `packages/adapter-bun/test/adapter.test.ts` |
| Freshly written files, bundler errors | `packages/adapter-bun/test/compile.test.ts` |
| License, README | `packages/adapter-bun/test/{upstream,readme}.test.ts` |
| Vendored files pass the gate | `task lint:ts` and `task lint:format` inside `task check` |
| Empty directory, assets, port, default port, health, signal, `.env`, `bunfig.toml`, reported error | `tests/web/executable.test.ts` |
| Web build compiles ahead of time | `tests/repo/web.test.ts` |
| All test-determinism scenarios | `tests/repo/test-determinism.test.ts`, `tests/repo/prepared-build.test.ts` |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

Decisions 1 to 13 match. Trial counts and the TypeScript 7.1 build crash (Decisions 2 and 7) describe experiments and have no counterpart in the code.

| Contract | Result |
|---|---|
| `requirePreparedWebBuild` | matched, `tests/support/web-binary.ts:15` |
| `nestedWebBuilds` | matched, `tests/repo/determinism-scan.ts:339` |
| `isExactVersion` | matched, `tests/repo/helpers.ts:60` |
| `scripts/measure-binary.ts` output | matched, `scripts/measure-binary.ts` |
| `apps/web/tsconfig.check.json` | matched |
| `typecheck` script | matched, `apps/web/package.json:16` |
| `web:sync` | matched with its deviation, `Taskfile.yml:34-49` |
| `lint:ts`, `lint:format`, `fmt:ts` | matched, `Taskfile.yml:61,165,172` |
| `engines.bun`, `packageManager` | matched, `package.json:50-53` |
| Web `buildOptions` | matched with its deviations, `apps/web/vite.config.ts:42-45` |
| `livespec` executable and `.env` (public) | matched; the binary started and answered with `LIVESPEC_LOG_LEVEL=verbose` in the directory's `.env` |

**Drift warnings** (non-blocking):

- None.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

**Commit range**: `b58574b5..7c382afa`

---

## Issues

**CRITICAL**: none.

**WARNING**

- **W4.** CI has not run on this branch. On Linux arm64 (`oven/bun:1.5.0` container) the binary built ahead of time, started, served the page and an asset, ignored `.env` and stopped on SIGTERM, and 65 executable, telemetry and adapter tests passed. Playwright and journeys on Linux x64 are not verified. Run `e2e.yml` with `workflow_dispatch` before merge.

Closed since iteration 1: W1 (sentence in `apply.md` corrected), W2 (scenario and executable test added; the test fails on a JIT build that loads `bunfig.toml`, while an ahead-of-time build runs no `preload` with either value), W3 (confirmed by the owner at the code review gate).

**SUGGESTION**

- `tests/repo/lint-rules.test.ts:14-70`: assert a non-zero exit for a `.ts` lint error.
- No test covers `noUncheckedIndexedAccess` for package files; assert the option in the root `tsconfig.json`.
- `tests/web/executable.test.ts:230`: compare the served asset with the client output file (predates this change).
- `tests/support/web-binary.ts:105-109`: the comment still describes #77 as open; it is closed (predates this change).
- `packages/adapter-bun/test/compile.test.ts:59-64`: the test depends on the large build still running; prove it on the affected version again if it is ever used for another Bun release.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting: W4, which must be closed before merge
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**:

Resume finalize at its step 3, then `/opsx-archive`.
