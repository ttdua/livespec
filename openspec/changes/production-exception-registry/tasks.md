## 1. Scripts follow the production rules

Blocked by: none

- [ ] 1.1 Change the lint tests so that `scripts/**` and `packages/*/scripts/**` are production code, and see them fail
- [ ] 1.2 Remove both patterns from `testFiles` and from the override in `.oxlintrc.json`
- [ ] 1.3 Fix the 23 findings in `scripts/` and `packages/forge/scripts/` without a suppression; output stays the same

## 2. Registry and comparison

Blocked by: 1

- [ ] 2.1 Write failing tests for reading entries: valid, missing field, extra field, unknown kind
- [ ] 2.2 Write failing tests for the comparison: approved, not approved, matching nothing, changed code, a copy, refused
- [ ] 2.3 Write failing tests for the project reader: production files, test files, lint exclusions, `*_test.go`, untracked files
- [ ] 2.4 Implement the registry, the comparison and the project reader

## 3. Directives in TypeScript, JavaScript, Svelte, CSS, HTML and Go

Blocked by: 2

- [ ] 3.1 Write failing tests for every directive, comment form, covered content and refusal, and for text that only mentions a directive
- [ ] 3.2 Implement the directive reader
- [ ] 3.3 Test that the repository holds exactly the six approved suppressions

## 4. Rust attributes

Blocked by: 2

- [ ] 4.1 Write failing tests for the covered item, for `rustfmt::skip`, and for refused `allow` and inner attributes
- [ ] 4.2 Write failing tests for a module declared for tests and for production, a production `path` to a test file, and `union as T`
- [ ] 4.3 Extend the attribute reader and add the findings for Rust files

## 5. Strict level, lint and format configuration

Blocked by: 2

- [ ] 5.1 Write failing tests for each way to loosen `.oxlintrc.json` and `bunfig.toml`, and for tightening and test overrides
- [ ] 5.2 Add `lint/strict-level.json` with the lint part, and the test that it holds every configured rule
- [ ] 5.3 Implement the findings for the lint and format configuration
- [ ] 5.4 Write failing tests for stray configuration, a `prettier` key and tracked files that git ignores; implement them

## 6. Type check, Clippy and other tool configuration

Blocked by: 5

- [ ] 6.1 Write failing tests for each way to loosen a `tsconfig*.json`, `clippy.toml` and `Cargo.toml`
- [ ] 6.2 Write failing tests for extra tool configuration files and the Svelte warning filter
- [ ] 6.3 Add the type check and Clippy parts of the strict level and implement the findings
- [ ] 6.4 Remove `src/service-worker` from both web `tsconfig` files

## 7. Switch the gate to the checker

Blocked by: 3, 4, 6

- [ ] 7.1 Change the Taskfile tests for the leaf `lint:exceptions` and see them fail
- [ ] 7.2 Rewrite `lint/exceptions.json` with exactly the 28 approved entries
- [ ] 7.3 Replace `check-exceptions.ts`, add the leaf, and remove `check-rust-attributes.ts` and `livespec/approved-exceptions` with their fixtures and tests
- [ ] 7.4 Describe the registry in `AGENTS.md`, with its repository test
- [ ] 7.5 Run `task check` and show each acceptance criterion of #280 on a deliberate violation
