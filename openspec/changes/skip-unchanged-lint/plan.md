# Skip Unchanged Lints Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** `task lint` skips a language lint whose input is the same as at its last successful run.

**Architecture:** The three language lints in `Taskfile.yml` declare `sources`. They and the four `lint:types` leaves create a marker file as their last command and declare it in `generates`. One test runs the real Taskfile with stub commands; another compares the declared sources with the tracked files.

**Tech Stack:** go-task 3.55.0, `bun:test`.

## Global Constraints

- The commands of the lints do not change; only the marker commands are added around them.
- Tests never write a file and then execute it: stubs are committed fixtures with mode 755.
- `lefthook.yml`, `lint:format` and `lint:exceptions` do not change.
- Every test process runs without `GIT_*` variables (`withoutGitEnv`).

## Review Focus

- A lint that is cancelled because another lint failed (`failfast`): it runs next time. Which lints are cancelled depends on timing, so this is pinned through the shared marker by `a killed lint runs again`.
- A deleted file: its lint runs. Pinned by `a change runs the lint of its language`.
- A tracked TypeScript file in a new top-level folder: covered. Pinned by `language lint sources cover every tracked file`.
- A new `include_str!` of a file outside `crates/`: the coverage test names it. Pinned by `Rust embeds are covered`.
- A gitignored file changes: no lint runs. Pinned by `a documentation change runs no language lint`.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `vars.PASSED` in `Taskfile.yml` | new | `"{{.ROOT_DIR}}/.task/passed"` | no |
| Success marker | new | empty file `.task/passed/<task name>`, for example `.task/passed/lint:ts` | no |
| Skippable check | new | `generates: ["{{.PASSED}}/{{.TASK}}"]`; first command `rm -f "{{.PASSED}}/{{.TASK}}"`; last command `mkdir -p "{{.PASSED}}" && touch "{{.PASSED}}/{{.TASK}}"` | no |
| `lint:ts` sources | new | `use_gitignore: true`; `**/*.{ts,mts,cts,tsx,js,mjs,cjs,jsx,svelte,json}`, `**/.*.{ts,mts,cts,tsx,js,mjs,cjs,jsx,svelte,json}` (go-task wildcards skip hidden files, so the dot is named; `covers` follows the same rule), `.oxlintrc.json`, `.gitignore`, `apps/web/static/**`, `bunfig.toml`, `bun.lock`, `Taskfile.yml`, `exclude: .e2e/**` | no |
| `lint:rust` sources | new | `use_gitignore: true`; `crates/**`, `Cargo.toml`, `Cargo.lock`, `{.,}clippy.toml`, `{.,}rustfmt.toml`, `rust-toolchain*`, `.cargo/**`, `packages/telemetry/tests/scrub.vectors.json`, `Taskfile.yml` | no |
| `lint:go` sources | new | `use_gitignore: true`; relative to its `dir`: `**`, and `{{.ROOT_DIR}}/Taskfile.yml` | no |
| Stub commands | new | `tests/repo/fixtures/lint-stubs/{bun,bunx,cargo,go,gofmt}`: append `<name> <args>` as one line to `$STUB_LOG`; exit 1 when `<name> <args>` starts with a non-empty `$STUB_FAIL`; run `kill -9 $PPID` when it starts with a non-empty `$STUB_KILL` | no |

---

## Task 1: Skip unchanged lints — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4, 1.5, 1.6
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `tests/repo/fixtures/lint-stubs/{bun,bunx,cargo,go,gofmt}`, `tests/repo/lint-skip.test.ts`
- Modify: `Taskfile.yml`, `tests/repo/scripts.test.ts`, `tests/repo/agents-md.test.ts`, `AGENTS.md`

**Interfaces:**
- Consumes: `ROOT` from `tests/repo/helpers.ts`; `makeTemp`, `cleanupTemp`, `withoutGitEnv` from `packages/repo-git/tests/support/temp.ts`.

### 1.1 Behaviour test

- [ ] **Step 1:** Write the five stubs from the Contracts table. `gofmt` prints nothing, since output means unformatted files.
- [ ] **Step 2:** In `tests/repo/lint-skip.test.ts` write `project()`: a temporary directory with a copy of the repository's `Taskfile.yml` and `.gitignore`, run through `git init`, holding `README.md`, `packages/a/src/a.ts`, `crates/pi-acp/src/main.rs`, `crates/pi-acp/pig-bridge/main.go`, `packages/telemetry/tests/scrub.vectors.json`, `scripts/design/a.ts`, `crates/pi-acp/extension/a.ts`, `apps/web/src/a.ts`, and what the preconditions need: a symlink `node_modules/.bin/e2e` to the existing `tests/repo/fixtures/task-stubs/e2e`, `apps/web/package.json`, `apps/web/node_modules/$app/tsconfig.json` and `apps/web/.svelte-kit/types/route_meta_data.json`. Write `lint(dir, task, env)`: run `task <task>` there with the stubs first on `PATH`, and return the exit code and the lines logged by this run. Match logged lines with a regular expression such as `/^cargo /`: `executable-scan.ts` reads the string `"cargo "` in a call as a cargo command. Give the tests that run several tasks an explicit timeout of 30 seconds, with a `// timeout: <reason>` comment on the same line, which `determinism-scan.ts` requires above 5 seconds.
- [ ] **Step 3:** Write the tests. Each starts from a project whose `task lint` has passed. "Has" and "no" refer to lines in the log; the format, exception and type checks may log too.

| Test | Action, then `task lint` | Expected log |
|---|---|---|
| `a documentation change runs no language lint` | change `README.md` and add `target/x.json`, which is ignored | no `bun lint`, `cargo` or `go vet` line; has `bun fmt --no-script --check` and `bun scripts/lint/check-exceptions.ts` |
| `a change runs the lint of its language` (`test.each` over TypeScript, Rust and Go, each with a changed, an added, a deleted and a renamed file) | do that to `packages/a/src/a.ts`, `crates/pi-acp/src/main.rs` or `crates/pi-acp/pig-bridge/main.go`, or add a file beside it | TypeScript: has `bun lint --no-script --type-aware --deny-warnings`, no `cargo` or `go vet`; Rust: has all three `cargo` commands, no `bun lint` or `go vet`; Go: has `gofmt -l .` and `go vet ./...`, no `bun lint` |
| `an embedded file runs the Rust lint` | change `packages/telemetry/tests/scrub.vectors.json` | has the `cargo` commands |

- [ ] **Step 4:** Write the tests of single tasks with `test.each` over this table. Each starts from a new project in which no task has run. "The command" is the line in the second column, which is also the value of `STUB_FAIL` or `STUB_KILL`.

| Task | Command | Input to change |
|---|---|---|
| `lint:ts` | `bun lint` | `packages/a/src/a.ts` |
| `lint:rust` | `cargo fmt` | `crates/pi-acp/src/main.rs` |
| `lint:go` | `go vet` | `crates/pi-acp/pig-bridge/main.go` |
| `lint:types:root` | `bun check --no-script -p .` | `packages/a/src/a.ts` |
| `lint:types:design` | `bun check --no-script -p scripts/design` | `scripts/design/a.ts` |
| `lint:types:pi-acp` | `bun check --no-script -p crates/pi-acp` | `crates/pi-acp/extension/a.ts` |
| `lint:types:web` | `bun run` | `apps/web/src/a.ts` |

  - `an unchanged leaf is skipped`: run twice; the second run does not log the command.
  - `a failed lint runs again`: a run with `STUB_FAIL` exits non-zero; a second run with it logs the command and exits non-zero again; a run without it logs the command and exits 0.
  - `a killed lint runs again`: a passed run; change the input; a run with `STUB_KILL` logs the command and does not exit 0; the next run logs the command and exits 0.
  - `a failed lint of the umbrella runs again`, once: `task lint` with `STUB_FAIL` set to `cargo fmt` exits non-zero; the next `task lint` logs all three `cargo` commands and exits 0; the one after that logs no `cargo` line.
- [ ] **Step 5:** Run `bun test tests/repo/lint-skip.test.ts`. Expected to fail: the documentation test; the language tests; `an unchanged leaf is skipped` for the three language lints; `a killed lint runs again` for the four `lint:types` leaves; the umbrella test, at its third run. Everything else passes already, the embedded file test included.

### 1.2 Coverage test

- [ ] **Step 6:** In `tests/repo/scripts.test.ts` add `covers(name: string, path: string): boolean`: `path` matches a string entry of the task's `sources` and no `exclude` entry, using Bun's `Glob`. It resolves `{{.ROOT_DIR}}/` and the task's `dir`, so `path` is always relative to the repository root. Add `dir?: string` and `use_gitignore?: boolean` to `Task`. Then add:
  - `language lint sources cover every tracked file`: from `git ls-files`, the list of uncovered files is `[]` for `lint:ts` over all script, Svelte and JSON files outside `.e2e/`; for `lint:rust` over everything under `crates/`, `Cargo.toml`, `Cargo.lock` and `clippy.toml`; for `lint:go` over everything under `crates/pi-acp/pig-bridge/`. Each list of candidates is non-empty. Also covered: `.oxlintrc.json`, `bunfig.toml` and `bun.lock` for `lint:ts`, and `Taskfile.yml` for all three. All three have `use_gitignore: true`.
  - `Rust embeds are covered`: resolve the path of every `include_str!("…")` and `include_bytes!("…")` in the tracked `crates/**/*.rs` relative to its file. The result contains `packages/telemetry/tests/scrub.vectors.json`, and none of the paths is uncovered by `lint:rust`.
- [ ] **Step 7:** Run `bun test tests/repo/scripts.test.ts`. Expected: the two new tests fail.

### 1.3 Language lints

- [ ] **Step 8:** In `Taskfile.yml` add `PASSED`, and give `lint:ts`, `lint:rust` and `lint:go` their sources and the skippable-check shape from the Contracts table.
- [ ] **Step 9:** Run both test files. Expected: only the killed cases of the `lint:types` leaves, and the exact-command assertions for `lint:ts` and `lint:rust`, still fail.

### 1.4 Type checks

- [ ] **Step 10:** Give the four `lint:types` leaves the skippable-check shape; their `sources` stay.
- [ ] **Step 11:** In `tests/repo/scripts.test.ts` add `checkCommands(name: string): string[]`: assert that the task's `generates`, first and last command have the skippable-check shape, and return the commands between them. Use it in `type check leaves use bun check, the web leaf uses svelte-check`, `lint and format run on Bun's own tools` (for `lint:ts`) and `lint:rust runs the production rules`, with their expected commands unchanged. Add `lint:go runs gofmt and go vet` with its two commands.
- [ ] **Step 12:** Run `bun test tests/repo/lint-skip.test.ts tests/repo/scripts.test.ts tests/repo/test-determinism.test.ts`. Expected: 0 fail.
- [ ] **Step 13:** Commit: `ci(lint): skip a lint whose input has not changed`.

### 1.5 Documentation

- [ ] **Step 14:** In `tests/repo/agents-md.test.ts` add `documents skipped lints`: `AGENTS.md` contains `task --force lint:rust` and `task --force lint:go`. Run it. Expected: fail.
- [ ] **Step 15:** Under the `task check` list in `AGENTS.md` add: "`task lint` skips a type check or language lint whose input is the same as at its last successful run; `lint:format` and `lint:exceptions` always run. After a Rust or Go upgrade, run `task --force lint:rust` or `task --force lint:go`. A file that Rust embeds from outside `crates/` goes into the `sources` of `lint:rust`." Run the test. Expected: pass.
- [ ] **Step 16:** Commit: `docs(agents): explain skipped lints`.

### 1.6 Real repository

- [ ] **Step 17:** With the real tools, run `task lint` until it passes, then time `task --verbose lint` after each of: a well-formatted line added to `README.md`; a comment added to a TypeScript file outside `crates/`; a comment added to a Rust file. Restore each file before the next. Expected: after the `README.md` line, `lint:ts`, `lint:rust` and `lint:go` are reported as `is up to date`; after the TypeScript comment, `lint:rust` and `lint:go` are; after the Rust comment, `lint:ts` is. Record the times in the report.
- [ ] **Step 18:** Add a TypeScript file with a lint error and run `task lint:ts` twice. Expected: both fail and name the file. Remove it.
- [ ] **Step 19:** Run `caffeinate -i task check`. Expected: exit 0. Run `git status --short`. Expected: empty.

---

## Scenario → test

- Unchanged leaf is skipped → `lint-skip.test.ts`: `an unchanged leaf is skipped`
- Documentation change runs no language lint → `lint-skip.test.ts`: `a documentation change runs no language lint`
- Change runs the lint of its language → `lint-skip.test.ts`: `a change runs the lint of its language`
- Embedded file runs the Rust lint → `lint-skip.test.ts`: `an embedded file runs the Rust lint`
- Failed lint runs again → `lint-skip.test.ts`: `a failed lint runs again`, `a failed lint of the umbrella runs again`
- Killed lint runs again → `lint-skip.test.ts`: `a killed lint runs again`
- Sources are guarded → `scripts.test.ts`: `language lint sources cover every tracked file`, `Rust embeds are covered`, and the existing `skippable leaves declare complete sources`; the existing test for `.task/` in `.gitignore`
- Skipping is documented → `agents-md.test.ts`: `documents skipped lints`
