## Context

go-task skips a task whose `sources` have the same checksum as at its last run; the state is in `.task/`. The `lint:types` leaves and `build:web` use this already. Lint runs only in the local hook, so a wrong skip reaches `main`.

Observed with go-task 3.55.0 on a sample project and on a prototype of this change:

| Event | Next run |
|---|---|
| File changed, added, deleted or renamed | runs |
| File touched, content the same | skipped |
| Command failed, interrupted, terminated, or cancelled by `failfast` | runs |
| File edited while the command runs | runs |
| go-task killed with `SIGKILL` while the command runs | **skipped**, although nothing passed |

## Goals / Non-Goals

**Goals:**
- Skip a language lint whose input is the same as at its last successful run.
- Never skip after a run that did not finish successfully.
- Fail a test when the declared input is incomplete.

**Non-Goals:**
- Linting only the changed files.
- Skipping `lint:format` and `lint:exceptions`, or changing tests, builds and hooks.
- Noticing a new Rust or Go toolchain.

## Decisions

**D1: Checksum `sources` with `use_gitignore`.** This is the mechanism already in use. `use_gitignore: true` leaves out `node_modules/` and build output, and is faster: the check for TypeScript took 0.7 to 1.1 seconds, against about 2 seconds with `exclude` patterns. Selecting tasks from `git diff` in the hook was rejected: it compares with the last commit, so a problem committed with `--no-verify` would stay hidden.

**D2: Declare TypeScript input by folder and file type.** `lint:ts` lists the script, Svelte and JSON files of each source folder and of the root, plus its configuration. A root-level `**` was tried and rejected: go-task drops a whole pattern when its walk meets an unreadable folder or a broken link, also in a gitignored folder, and `cargo` writes to `target/` during `task lint`. A new source folder needs an entry; the coverage test fails until it has one.

**D3: Declare Rust input as all of `crates/`, the workspace and tool files, and the one embedded file outside it.** That file is `packages/telemetry/tests/scrub.vectors.json`. A change to the Go bridge therefore also runs the Rust lint; it takes about 1.5 seconds and keeps the list simple.

**D4: A marker file proves success.** Each skippable check first deletes `.task/passed/<task>`, runs its commands, and creates the file last. The file is declared in `generates`, so go-task runs the check whenever it is missing. This closes the `SIGKILL` case. `build:web` is left alone: it already declares its output.

**D5: The four `lint:types` leaves get the marker too.** They have the same gap under the same requirement, and one rule for all skippable checks is easier to test than two.

**D6: Two kinds of tests.** One reads `Taskfile.yml` and compares each lint's `sources` with the tracked files and with the files that Rust embeds. The other runs the real `Taskfile.yml` in a temporary project with stub commands, and observes which lints run. The stubs are committed fixtures, because a test may not write a file and then execute it (`tests/repo/executable-scan.ts`).

## Risks / Trade-offs

- [A lint reads a file that is not declared] → broad patterns, and the coverage test for tracked and embedded files.
- [A Rust or Go upgrade brings new rules that do not run] → `AGENTS.md` names `task --force lint:rust` and `task --force lint:go`.
- [A broken link or unreadable folder in `packages/*/node_modules` hides later changes in `packages/`] → accepted: rare, and `lint:types:web` on `main` has the same limit. `task --force lint:ts` runs it.
- [An unchanged TypeScript lint still costs about a second for the checksum] → accepted; the lint itself takes 4 to 9 seconds.
- [A new worktree copies `.task/` and so inherits the passed state] → correct, because the checksum is compared with the files of that worktree.
