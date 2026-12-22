## Design Summary

`move-tests-out-of-src` (issue #276, part of #275) makes location, not file name, decide what is production code. Everything under `src/` is production; test code of a package lives in `packages/<name>/tests/`.

**Why.** Lint relaxes its rules by file name, so any file can escape the strict rules by its name. `packages/orchestrator/src/runtime/harness.ts` already does: it is production code, but it matches `**/harness.ts`. The later changes of #275 need a boundary they can trust.

**Goals.**

- Test code of every package except the `adapter-bun` fork lives in `packages/<name>/tests/`, mirroring `src/`.
- The public subpaths `@livespec/<name>/fakes` and `/testing` keep working; only their targets change.
- No name pattern in the lint configuration can turn a file under `src/` into test code.
- A lint rule refuses test code under `packages/*/src` and `apps/*/src`, so the pre-commit hook stops the commit.
- Every guard that selects files by path still finds its files and still fails on a violation.

**Non-goals.** Logic changes in tests or production. Moving the root `tests/`. Moving Rust unit tests. Classifying `scripts/**` (#280). Refusing imports of test code from production code (#283).

**Anti-goals.** A guard that passes because it matches no file. A test lost in the move without anyone noticing. A production exception approved by an agent.

**What the scan at 52d5f6ce found.** `packages/*/src` holds 581 `*.test.ts` files and 161 files that match a support pattern, one of which is the production `harness.ts`. Some support code matches no pattern today, so it is held to production rules by accident: ten `fake.ts` files in `contracts`, `in-memory-repository.ts` in `durable-docs` and `acp/smoke/support.ts` in `session-pool`.

**Trial in a throwaway clone.** Moving 800 files, `adapter-bun` included, and rewriting 1,415 import paths gave no name collision, and type check and lint passed. `packages/` ran 6,327 tests before and after. Two moved tests failed because they read their own folder (`tea-config`, `workspace/boundary`). Two ACP tests also failed; both passed in three later runs, while a third ACP test failed once in those runs and once before the move, so they look flaky and not caused by the move. With `adapter-bun/test` back in its place, type check passed, and lint passed once the fork's own lint configuration named that folder as test code. In the same setup, files in `src/`, including one named `src/testing/harness.ts`, and a file in another package's `test/` folder got the production rules.

**Existing requirements involved.**

| Capability | Requirement | Effect |
|---|---|---|
| `repo-scaffold` | Package tests with bun test | Altered: states where package tests live |
| `repo-scaffold` | Strict TypeScript | Altered: names package tests as type-checked |
| `repo-scaffold` | Lint and format | Altered: location decides which files are test code, and lint refuses test code in `src/` |
| `repo-scaffold` | Contributor conventions | Altered: `AGENTS.md` states the layout and the rule against test code in `src/` |
| `test-determinism` | Test determinism guards | Altered: scenario paths, and the timer guard covers all package test support code |
| `orchestrator` | The requirement that limits `@earendil-works/*` imports to `src/runtime/` and `src/testing/` | Path correction only: `src/testing/` becomes `tests/` |

The issue names only the first two capabilities. The `orchestrator` spec is added because its text would be false after the move.

## Alternatives Considered

### Alternative A: One pull request, moved by a script
- **Approach**: a throwaway script moves the files and rewrites the import paths. Hand edits cover the guards, configuration and tests that read files by path. Everything lands together.
- **Pros**: one layout at any time; the lint patterns go away in the same change; the test count is compared once.
- **Cons**: a diff of about 800 files. Review has to rely on Git showing renames and on the test count.
- **Why not chosen**: n/a (chosen).

### Alternative B: One pull request per package
- **Approach**: move the packages one at a time and drop the lint patterns at the end.
- **Pros**: small diffs.
- **Cons**: both layouts live side by side, so every guard has to accept both. The name loophole stays open until the last package, and #280, #281 and #282 wait longer.
- **Why not chosen**: more work and a longer time with the problem unsolved.

### Alternative C: Keep tests in `src/` and tighten the patterns
- **Approach**: replace the broad patterns with a list of exact files.
- **Pros**: almost no diff.
- **Cons**: names still decide, and the list needs upkeep for every new support file.
- **Why not chosen**: it contradicts the owner decision in #275 that tests live in `packages/<name>/tests/`.

## Agreed Approach

Alternative A. It closes the loophole in one step and leaves one layout. The trial shows the move is mechanical, and Git recorded nearly every file as a rename.

## Key Decisions

Decided by the owner:

- **`packages/adapter-bun` is left out.** It is a fork of an outside project, so its tests stay in `packages/adapter-bun/test/`. The configuration names that exact folder; no other package may use `test/`.
- **Test code in production folders is a lint error (owner decision).** It is a rule in the repository's own lint plugin, next to `livespec/approved-exceptions`, not a repository test that scans the tree. The pre-commit hook already runs `task lint`, so the commit stops, and the message names the file and the folder it belongs in. Editors that show lint findings can show it too. `AGENTS.md` states the same rule, so agents know it before they write the test. The rule gets its own fixture test, like the other rules of the plugin, to prove it reports a violation.
- **One pull request, merged early.** No pull request was open at the time of the scan. In a trial merge, Git carried edits of an existing test over to its new path. A test file added under `src/` by another branch stays there, and the new lint rule reports it.

Proposed by the agent, accepted with the approach:

- **Support code is moved by what it does.** The files listed above that match no pattern move too.
- **`noopLogger` and `noopTracer` stay in `src/`.** Production code uses them, so their files are renamed from `fake.ts` to `noop.ts`. The exported names do not change.
- **`spec-init.fake.ts` in `apps/web` joins the dev fixture.** The dev fixture runs it, so it moves to `dev-fixture/server/` and loses the `.fake` suffix.
- **The rule refuses test-like names and `bun:test` imports under `src/`.** `harness.ts` is not a refused name. The rule has no exception list of its own.
- **Known limits of the rule.** A comment that disables this rule by name is itself reported by `livespec/approved-exceptions`. A blanket `/* oxlint-disable */` at the top of a file silences both rules; this gap already exists for every lint rule, and #280 closes it with a checker outside `bun lint`. `git commit --no-verify` skips the hook, and the hook is configured to skip merges and rebases; #279 covers those by running lint on pull requests.
- **The timer guard covers all package test support code.** This brings in five calls in four files that it did not see before. Each gets a reasoned entry in the test allow-list, which is not a production exception.
- **Rust tests that read JSON from `packages/*/src`** get the new paths.

No production exception is needed: `harness.ts` passes the production rules without a change.

## Open Questions

None.
