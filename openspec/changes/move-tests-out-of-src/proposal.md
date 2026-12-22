## Why

Test code and production code share `src/`, and lint tells them apart by file name. Any file can escape the strict production rules by its name, and `packages/orchestrator/src/runtime/harness.ts` already does. The owner decided in #275 that everything in `src/` is production and that tests live in `packages/<name>/tests/`. The next changes of #275 (exception registry, import boundary, comment rules) need this boundary, so it comes first.

## What Changes

**Where package tests live**
- From: tests, fakes, contract suites and helpers sit in `packages/*/src`, and some packages also have a `test/` folder.
- To: they live in `packages/<name>/tests/`, mirroring `src/`. `packages/adapter-bun/test/` stays, because that package is a fork (owner decision).
- Reason: the folder says what is production.
- Impact: non-breaking. `@livespec/<name>/fakes` and `/testing` keep their names; only their targets in `package.json` change.

**How lint selects test code**
- From: file name patterns such as `**/harness.ts` and `**/testing/**`.
- To: folders outside `src/` only.
- Reason: a name must not relax the rules.
- Impact: `harness.ts` of the orchestrator gets the production rules and passes them unchanged.

**Test code in a production folder**
- From: accepted.
- To: the lint error `livespec/no-test-code-in-src`, so the pre-commit hook stops the commit.
- Reason: agents get stopped at once, not at review.
- Impact: contributors must put tests in `tests/`; `AGENTS.md` says so.

Also in this change:

- `noopLogger` and `noopTracer` stay in `src/` in files named `noop.ts`, because production code uses them.
- `spec-init.fake.ts` in `apps/web` moves into the dev fixture that runs it.
- Repository guards that select files by path follow the move, and fail when a pattern matches no file.
- The timer guard covers all test support code of the packages.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `repo-scaffold`: *Strict TypeScript* names package tests; *Package tests with bun test* states where they live; *Lint and format* selects test code by folder and refuses it in `src/`; *Contributor conventions* adds the location rule to `AGENTS.md`.
- `test-determinism`: *Test determinism guards* covers all package test support code, refuses a pattern without files, and uses the new paths in its scenarios.
- `orchestrator`: *Package import boundaries* names `tests/` instead of `src/testing/`.

## Impact

- **Files**: 800 files of the packages move, and import paths in them and in root `tests/` change. No test or production logic changes.
- **Configuration**: `.oxlintrc.json`, `packages/adapter-bun/.oxlintrc.json`, `.oxfmtrc.json`, `.gitignore`, `tsconfig.json`, `Taskfile.yml`, and the `exports` of the packages that declare `/fakes` or `/testing`.
- **Tooling**: one new rule in `scripts/lint/livespec-plugin.ts`.
- **Rust**: two test paths in `crates/pi-acp` that read JSON from a package.
- **Dependencies**: none added.
- **Other branches**: a branch that adds a test under `src/` gets the lint error after it takes in this change. #280, #281 and #282 start after this one is merged.
- **Exceptions**: no production exception is added.
- **Archive order**: `upgrade-bun-1-5` is merged but not archived, and it modifies three of the requirements changed here (*Strict TypeScript*, *Lint and format*, *Test determinism guards*). The delta specs of this change start from its text, so it must be archived first.
