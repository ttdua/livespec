## Why

The `pre-commit` hook runs the TypeScript, Rust and Go lints on every commit, also when none of their files changed. A documentation commit waits for all three, and the first commit in a worktree without a Rust build waited 51 seconds for Clippy although it touched no Rust file. A lint whose input is the same as when it last passed cannot find anything new, so running it again is wasted time.

## What Changes

**Language lints**
- From: `lint:ts`, `lint:rust` and `lint:go` run on every `task lint`.
- To: each is skipped when nothing it reads has changed since it last passed. When it runs, it still checks every file of its language.
- Reason: a commit waits only for the checks its changes can affect.
- Impact: non-breaking. The hook and the task names stay the same.

**Passed means finished**
- From: go-task records a type check's input before the check runs, so a check killed by the system counts as passed.
- To: a type check or language lint is skipped only after a run that finished successfully.
- Reason: a skipped lint must never hide a problem, as no other gate reruns lint.
- Impact: non-breaking. The four type checks get this rule too, because they share the requirement and the mechanism.

**Guard**
- A repository test fails when a tracked file that a language lint reads is missing from its declared input.

## Capabilities

### New Capabilities

None

### Modified Capabilities
- `ci-pipeline`: `Skipped when unchanged` also covers the language lints and defines what counts as passed.

## Impact

- `Taskfile.yml`: `lint:ts`, `lint:rust`, `lint:go` and the four `lint:types` leaves.
- `tests/repo/scripts.test.ts`, a new `tests/repo/lint-skip.test.ts` and its stub commands.
- `AGENTS.md`: when a lint is skipped and how to force one.
- No product code, dependency, workflow or hook changes.
