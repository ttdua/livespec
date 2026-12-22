## Context

`brainstorm.md` holds the agreed approach and the owner's decisions. This document covers how it is built.

Facts that shape the design, from trials at 52d5f6ce:

- `.oxlintrc.json` lists the same name patterns twice: in `settings.livespec.testFiles`, read by `livespec/approved-exceptions`, and in `overrides[0].files`, which turns the relaxed rules on.
- `packages/adapter-bun/.oxlintrc.json` extends the root file. An override in the root file that names `packages/adapter-bun/test/**` has no effect on that package; an override in its own file does.
- `**/scripts/**` in both lists also matches a folder `src/scripts/`.
- The pre-commit hook runs `task lint`, not the tests. Files and lint configuration must therefore change in the same commit; the repository guards may follow in a later commit of the same branch.

## Goals / Non-Goals

**Goals:**
- Every commit of the branch passes `task lint`.
- The set of tests before and after can be compared by name, not only by number.
- Git records the moves as renames.

**Non-Goals:**
- Refusing imports of test code from production code (#283).
- A check that a blanket `oxlint-disable` cannot switch off (#280).
- Changing which files in `scripts/` count as test code (#280).

## Decisions

**1. The move is done by a throwaway script, which is not committed.** It moves the files, rewrites relative paths in imports, `new URL(...)` and `import.meta.dir` joins, and updates the `exports` targets. By hand, about 1,400 path edits would invite mistakes. The script has no use after the merge, so `plan.md` holds it for review and re-runs. It picks files by name, so it misses test support with an ordinary name. An import graph found eight such files, reachable only from tests: six parts of the `contracts` git and forge fakes, `test-store.ts` in `store` and `texts.ts` in `prompts`. They moved in a second commit.

**2. Test code is selected by folder in both lists of the root file.** The list becomes `packages/*/tests/**`, `packages/*/scripts/**`, `tests/**`, `e2e/**`, `e2e.config.ts`, `playwright.config.ts`, `scripts/**` and `crates/*/tests/**`. `**/scripts/**` is narrowed to `packages/*/scripts/**`, which matches the same files as today without reaching into `src/`. A repository test checks that no pattern matches a path under `src/` and that both lists are equal.

**3. The fork names its own test folder.** `packages/adapter-bun/.oxlintrc.json` sets `testFiles` to `packages/adapter-bun/test/**` and gets an override for `test/**` with the same rules as the root override, because test code is free everywhere. The configuration format has no way to share the list, so a repository test keeps the two equal.

**4. The ban on test code in `src/` is a rule in the existing lint plugin.** The owner asked for lint instead of a test. A separate script was considered; it would duplicate file selection and reporting that `bun lint` already does. The rule looks at the path and at `bun:test` imports, so it needs no type information. It runs on `.svelte` scripts and in the fork too. It keeps no exception list.

**5. The rule names the right folder in its message.** `packages/<name>/tests/` for packages, `packages/adapter-bun/test/` for the fork, `tests/<name>/` for apps. An agent can then fix the error without searching.

**6. A guard scans the code its rule is about.** Rules about production code (domain purity, what an entry may load, reads of the environment) scan `src/` only, so fakes and helpers leave their reach when they leave `src/`. Rules that are also meant for fakes or tests scan `{src,tests}`: `contracts`, `di`, the user entry check of `requests`, and the package bans of `reviews` and `units`. The living spec `domain-contracts` speaks of modules under `testing/` and of test files; that stays true for `packages/contracts/tests/testing/`, so it needs no change. Without this, the fakes of `contracts` would lose their rule against ambient time and foreign imports.

**7. A guard pattern that matches no file fails.** `loadNonEmpty` in `test-determinism.test.ts` checks the sum of all patterns today, so one dead pattern stays hidden. It will check each one. Guards without any such check get one. Folders are listed as separate patterns, not as `{src,tests}`, because a dead branch would hide behind a live one.

**8. Files that production code uses are renamed before the move.** `noop.ts` and the dev fixture's `in-memory-spec-init.ts` go first in their own commit, so the script can treat every `fake.ts` as test code.

No `public` contract changes: the package subpaths stay as they are.

## Risks / Trade-offs

- [A test gets lost in the move] → the test names from `task test:unit` are compared before and after; the difference may hold only tests this change adds.
- [A path inside a string is not rewritten] → type check finds imports; a search for old paths and the test run find the rest. The trial found two such tests, `tea-config` and `workspace/boundary`.
- [A guard goes quiet] → decision 7, plus a planted violation for each path-based guard, recorded in the change.
- [Another branch edits a moved test] → Git follows the rename. In a trial merge the edit landed at the new path.
- [Another branch adds a test under `src/`] → lint reports it on that branch's next commit. A merge commit itself skips the hook, so `task check` must run after taking in this change.
- [`upgrade-bun-1-5` is archived after this change] → its older text would overwrite ours. `finalize` checks that it is archived first.
- [Another change edits the same specs or configuration] → the later one rebases on `main` before its final check, as #275 states.
- [ACP tests are flaky] → they failed now and then before the move too. A failure there is run again and recorded, never fixed by raising a timeout.

## Migration Plan

One pull request. Rollback is a revert of its merge commit. Files added after the merge under `tests/` would then need the old layout by hand.

## Open Questions

None.
