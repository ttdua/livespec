## 1. Name production files as production

Blocked by: none

- [x] 1.1 Rename `fake.ts` and `fake.test.ts` to `noop.ts` and `noop.test.ts` in `packages/contracts/src/ports/logger` and `packages/contracts/src/ports/tracer`, and update their importers
- [x] 1.2 Move `apps/web/src/lib/features/settings/server/spec-init.fake.ts` to `apps/web/src/lib/features/dev-fixture/server/in-memory-spec-init.ts`, and update its two importers

## 2. Lint rule against test code in production folders

Blocked by: none

- [x] 2.1 Write failing tests in `tests/repo/lint-rules.test.ts` that lint a temporary tree with the rule turned on
- [x] 2.2 Add `livespec/no-test-code-in-src` to `scripts/lint/livespec-plugin.ts`; the repository configuration turns it on in group 3

## 3. Move the test code

Blocked by: 1, 2

- [x] 3.1 Record the list of tests that `task test:unit` runs before the move
- [x] 3.2 Write failing tests for the package layout, the package entries and the lint configuration
- [x] 3.3 Move the files with the throwaway script and fix the paths it does not cover
- [x] 3.4 Select test code by folder in `.oxlintrc.json` and `packages/adapter-bun/.oxlintrc.json`, turn the new rule on, and update `tsconfig.json`, `Taskfile.yml`, `.oxfmtrc.json` and `.gitignore`
- [x] 3.5 Update the paths in the allow-lists and the timeout baseline under `tests/repo`
- [x] 3.6 Compare the list of tests with the one from 3.1

## 4. Path-based guards

Blocked by: 3

- [x] 4.1 Add a file listing helper that fails when a pattern matches no file, and use it in the guards
- [x] 4.2 Point the timer guard at all package test support code, and give the five newly seen calls a reasoned allow-list entry
- [x] 4.3 Point the guards whose rule also covers fakes or tests at `src/` and `tests/`
- [x] 4.4 Plant a violation for each path-based guard and record that it fails

## 5. Contributor rules and final check

Blocked by: 4

- [ ] 5.1 State the test location rule in `AGENTS.md`, with a failing test in `tests/repo/agents-md.test.ts` first
- [ ] 5.2 Show that a commit with a test under `src/` is stopped by the hook, and that a type error in a moved test fails `task lint:types`
- [ ] 5.3 Search for old paths and run `task check`
