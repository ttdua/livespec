# Verification Report

**Change**: `move-tests-out-of-src`
**Verified at**: `2026-12-22 23:47`
**Iteration**: `1`
**Verifier**: parent agent ran every command below; `superspec.verifier` read the code independently (read-only)

**Outcome**: `PASS_WITH_WARNINGS`

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

**Result**:

```text
$ openspec validate move-tests-out-of-src --strict
Change 'move-tests-out-of-src' is valid
exit 0
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 17 of 17 (`openspec instructions apply`: `all_done`)

| Open task | Reason | Blocks archive? |
|---|---|---|
| none | | |

---

## 3. Requirement Evidence

- [x] MODIFIED: implementation evidence below. No ADDED, REMOVED or RENAMED requirement.

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| repo-scaffold: Strict TypeScript | MODIFIED | Pass | `tsconfig.json:19-22`; planted type errors in `packages/sample/tests/` and `packages/adapter-bun/test/` each fail `task lint:types` (exit 201) and are named |
| repo-scaffold: Package tests with bun test | MODIFIED | Pass | `tests/repo/package-layout.test.ts:20,43,57`; no tracked file with a test name and no `bun:test` under `packages/*/src` or `apps/*/src`; the only tracked `test/` folder is `packages/adapter-bun/test` |
| repo-scaffold: Lint and format | MODIFIED | Pass | `.oxlintrc.json:10,84,105`; `packages/adapter-bun/.oxlintrc.json:22,27`; `scripts/lint/livespec-plugin.ts:239-297`; planted files, see section 4 |
| repo-scaffold: Contributor conventions | MODIFIED | Pass | `AGENTS.md:25,31,46`; `tests/repo/agents-md.test.ts:62` |
| test-determinism: Test determinism guards | MODIFIED | Pass | `tests/repo/test-determinism.test.ts:348-410`; `tests/repo/helpers.ts:57`; planted timer and dead pattern both fail R1 |
| orchestrator: Package import boundaries | MODIFIED | Pass | `tests/repo/orchestrator-guard.test.ts:34` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test or to a check run by hand in this step
- [x] The project test command was run fresh in this step

**Test command**: `task check` (worktree, `7d9600f5`), exit 0
**Result**: `8078 pass, 0 fail, 4 skip` in 853 files; Rust: every suite passes, 3 tests ignored. `task lint:types:root` forced: no type errors in 2,361 files; `svelte-check`: 0 errors, 0 warnings.

The four skips are the smoke tests that need a real agent (`SMOKE_*`). `main` has the same four.

**Same tests before and after.** Fresh clones of `main` (`52d5f6ce`) and of this branch each ran `task test:unit`: both exit 0, 8,068 tests before and 8,082 after. Compared by file, class and name, with the old folders mapped to the new ones:

- 14 tests are new.
- 9 tests of the no-op logger and tracer moved from `fake.test.ts` to `noop.test.ts`.
- 1 test of the orchestrator guard has a new title, because the guard no longer allows `src/testing/`.
- No other test is missing.

`apply.md` states 8,071 before the move, because it counted after Task 2, which added three tests.

| Scenario | Test |
|---|---|
| Type error fails typecheck | `scripts.test.ts` "type error fails the fast check and names the file" |
| Unchecked index access fails typecheck | by hand: exit 201, file named |
| Svelte warning fails typecheck | `scripts.test.ts` "warnings fail lint and web typecheck"; by hand: exit 201 |
| Design script type error fails typecheck | by hand: exit 201, file named |
| Missing component import fails typecheck | `web-typecheck.test.ts` |
| Type error in a package test fails typecheck | `package-layout.test.ts` "package tests are type checked" (configuration); by hand: exit 201 for both folders |
| Sample package test runs | the `task test:unit` run above |
| Failing test fails the run | by hand: a planted failing test gives exit 201 |
| Package test entries resolve | `package-layout.test.ts` "package test entries resolve to tests/" |
| Lint error fails lint | by hand: exit 201 |
| Unformatted file fails format check | by hand: exit 201, file named |
| Docs and license are not format-checked | `format-scope.test.ts`; by hand: a planted file in `docs/` is not named |
| Lint error in a component script fails lint | `lint-rules.test.ts` "a lint error in a component script is reported" |
| Unformatted component is not reported | by hand: a planted `.svelte` file is not named |
| No oxc packages | `versions.test.ts` |
| Every configured rule runs | `lint-rules.test.ts` "every configured rule runs" |
| Lint result does not depend on an earlier typecheck | by hand in a fresh clone: `lint:ts` exit 0 before and after `lint:types` |
| A file name does not relax the rules | `lint-rules.test.ts` "a file name does not relax the rules"; by hand with `src/harness.ts` |
| Test file in a production folder is refused | `lint-rules.test.ts` "test code in a production folder is refused with the folder it belongs in"; by hand with the three paths of the scenario |
| Test runner import in a production folder is refused | `lint-rules.test.ts` "a bun:test import in a production folder is refused"; by hand with import, dynamic import and re-export |
| Commit with a test in a production folder is stopped | `hooks.test.ts` (the hook runs `task lint`); by hand: commit exit 1, `HEAD` unchanged |
| Test code stays free in its own folder | `lint-rules.test.ts` "ordinary names and test folders are not reported", "the fork's tests get the same relaxed rules"; by hand in both folders |
| Generated and local files stay untracked | `gitignore.test.ts` |
| Example env file is not ignored | `gitignore.test.ts` |
| AGENTS.md names the commands | `agents-md.test.ts` "names the commands" |
| AGENTS.md names layout and conventions | `agents-md.test.ts` "names layout and conventions" |
| Flaky test rule | `agents-md.test.ts` "Flaky test rule" |
| Test location rule | `agents-md.test.ts` "Test location rule" |
| New meaning-carrying timer is refused | `test-determinism.test.ts` R1 |
| Write then exec is refused | R3 |
| Own web build in a test is refused | R7 |
| Freed port is refused | R2 |
| Unexplained timeout raise is refused | R4 |
| Stale baseline entry is refused | R4 and "names a stale entry" |
| Fixture modes run at the default timeout | R4 |
| Wall-clock deadline in a timeout test is refused | R6 |
| Injected deadline is accepted | "accepts an injected ManualTimers" |
| Timeout-only test is allowed with a reason | R6 and "names a stale entry" |
| Nested task that may rebuild is refused | R7 |
| Stale build stops the nested task | `prepared-build.test.ts` |
| Timer in a test helper outside the usual folders is refused | R1; by hand: a planted helper in `packages/sample/tests/` is named |
| Guard pattern without files is refused | `helpers.test.ts` "rejects when one pattern matches nothing"; by hand: R1 fails with `no file matches tests/nowhere/**/*.ts` |
| Guard holds | `orchestrator-guard.test.ts` "invariant holds on the repository" |

Every file planted by hand was removed.

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

| Contract | Result |
|---|---|
| `livespec/no-test-code-in-src` | Matches, with both deviations of `apply.md` (path after `src/`, optional `.svelte` or `.d`): `scripts/lint/livespec-plugin.ts:239-297` |
| `testFiles` and `overrides[0].files` | Matches: `.oxlintrc.json:10,105`; pinned by `lint-rules.test.ts:300` |
| `packages/adapter-bun/.oxlintrc.json` | Matches: lines 22 and 27; pinned by `lint-rules.test.ts:336` |
| `exports` with `/fakes` or `/testing` | Matches: every target exists under `tests/`, subpaths unchanged; pinned by `package-layout.test.ts:20` |
| `repoFiles` | Matches, with the deviation of `apply.md`: `tests/repo/helpers.ts:57` |
| `lintTree` | Matches: `tests/repo/lint-rules.test.ts:162` |

Design decisions 1 to 8 match. `packages/orchestrator/src/runtime/harness.ts` and `lint/` are unchanged against `main`. In `packages/adapter-bun` only `.oxlintrc.json` changed.

**Drift warnings** (non-blocking):

- None.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean before this report was written

**Commit range**: `f20b2911..7d9600f5` (13 commits). `origin/main` has no newer commit.

---

## Issues

**CRITICAL**: none.

**WARNING**

- **W1. Two scenarios of this change are proven only by hand**: the stopped commit, and a type error in a package test. Automated tests cover the parts (the hook runs `task lint`, lint refuses the file, `tsconfig.json` includes the folders), but not the whole chain. Recommendation: accept. A test of the whole chain would run the full lint or type check inside the unit tests.
- **W2. E2E was not run.** Playwright and the journeys run on `main` after the merge. Runtime code changed only in file names and import paths, and the web build passes. Recommendation: watch the `e2e` run on `main` for `e2e-ok`.

**SUGGESTION**

- **S1.** Seven older scenarios of `repo-scaffold` have no test of their own and were checked by hand here: unchecked index access, design script type error, failing test, lint error, unformatted file, unformatted component, and lint after typecheck. They were in that state before this change. Recommendation: leave them out of this change.
- **S2.** Empty, untracked `packages/*/test/` folders remain on disk in this worktree. Git and a fresh clone do not have them. Recommendation: they go away with the worktree.
- **S3.** `apps/web/src/lib/server/composition/wire.ts:98` still imports a fake as a default. Recommendation: leave it to #283, which has it in scope.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting: W1 and W2
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**:

Run `/opsx-continue` in this worktree to create the finalize artifact, then `/opsx-archive`.
