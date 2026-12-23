# Verification Report

**Change**: `lint-format-coverage`
**Verified at**: `2026-12-23 15:20`
**Iteration**: `1`
**Verifier**: parent session (all runs), `superspec.verifier` (independent read-only evidence for checks 1 to 6)

All commands ran on HEAD `692d9f92`, in the worktree `/Users/naicoi/Projects/oss/livespec.lint-format-coverage` or in a fresh clone of it.

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

**Result**: exit 0, `Change 'lint-format-coverage' is valid`. Three warnings: a requirement text exceeds 500 characters. Accepted, so that each exclusion list and its rules stay in one place.

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 16 of 16

| Open task | Reason | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- [x] REMOVED: evidence the baseline behavior is gone
- [x] RENAMED: not applicable, none

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| No unwrap or expect in Rust production code | ADDED | Pass | `Taskfile.yml:181`, `clippy.toml:1-2` |
| No lint attributes in Rust production code | ADDED | Pass, see W1 | `Taskfile.yml:182`, `scripts/lint/rust-attributes.ts:98`, `scripts/lint/check-rust-attributes.ts` |
| Lint and format checks | ADDED | Pass | `bunfig.toml`, `.oxlintrc.json:22`, `scripts/lint/livespec-plugin.ts:245`, `tests/repo/check-config.test.ts` |
| Single quality command | MODIFIED | Pass | `Taskfile.yml:19`, `Taskfile.yml:175-182` |
| Vendored adapter package exempt from lint and format | ADDED | Pass | `.oxlintrc.json:22`, `bunfig.toml`, no configuration file in the package |
| Documented divergence from upstream | MODIFIED | Pass | `packages/adapter-bun/README.md:72` and its `diff` command |
| Grouped task names | MODIFIED | Pass | `Taskfile.yml:175-182` |
| pi-acp telemetry needs a working scrubber | ADDED | Pass | `crates/pi-acp/src/telemetry.rs:102-131`, `crates/pi-acp/src/main.rs:99-107`; the client is built only in `init`, which takes a `Scrubber` |
| Lint and format | REMOVED | Pass | `.oxfmtrc.json` is gone and a component is format-checked; the other scenarios are met below |
| Vendored adapter package | REMOVED | Pass | the package is no longer checked, and both nested configuration files are gone |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test, or to a check run by hand in this step where marked *by hand*
- [x] The project test command was run fresh in this step

**Test command**: `task check`, with the cached task state removed first
**Result**: exit 0. 8152 unit tests pass, 0 fail, 4 skipped (opt-in smoke tests); 263 Rust tests pass, 0 fail, 3 ignored; Go tests pass (Go's own cache); web build passes. A fresh clone after `bun install` gives the same: exit 0, 8152 pass, 0 fail.

**Also run**: `task e2e`, exit 0: 172 Playwright tests, 175 journeys replayed from the unchanged cache.

**Failed runs in this step**, each traced:

| Run | Failure | Cause |
|---|---|---|
| `task --force check` | `hook-env.test.ts`: the web build is not current | The flag, not the change: with `--force`, Task stores no checksum, so the nested `task --status build:web` finds none. Reproduced with a four-line Taskfile outside the repository |
| `task check` in the clone, load above 200 | `scripts.test.ts`, `test workers default to half the cores…` reached its 30 s limit | CPU contention. Three paired runs under load took 14 to 19 s on the base commit and 12 to 19 s here. Tracked by #272 |
| `task e2e`, load above 200 | `board-request-count.e2e.ts` reached its 30 s limit; it failed once more in 5 repeats | See W2 |

Test files are in `tests/repo/` unless a path is given.

| Scenario | Test |
|---|---|
| Unwrap in production code fails lint | `rust-rules.test.ts`, `refuses …`; by hand in `usage.rs`: exit 201, `usage.rs:58:19` |
| Unwrap in test code passes | `rust-rules.test.ts`, `passes unwrap in test code` |
| Suppressed unwrap still fails | `rust-rules.test.ts`, `refuses unwrap under allow` and `under expect`; by hand: `E0453` |
| Lint attribute in production code fails lint | `rust-rules.test.ts`, `reads …`, `skips test code and reports binaries and build scripts`; by hand: `usage.rs:57: lint attribute in production code` |
| Lint attribute in test code passes | same tests, see W1 |
| Text that mentions an attribute passes | `rust-rules.test.ts`, `reads text in …`; by hand: exit 0 |
| Lint error fails lint | `lint-rules.test.ts`, `the fork is not linted`; by hand: exit 201 |
| Unformatted file fails format check | `format-scope.test.ts` |
| Docs and license are not format-checked | `format-scope.test.ts` |
| Lint error in a component script fails lint | `lint-rules.test.ts`, `a lint error in a component script is reported`; by hand |
| Type-aware rules do not run in a component script | `lint-rules.test.ts`, test of that name |
| Unformatted component fails format check | `format-scope.test.ts`; by hand: exit 201, file named |
| Format command writes components | `format-scope.test.ts`; by hand: exit 0 after `task fmt` |
| Vendored pack text is not format-checked | `format-scope.test.ts` |
| Stray configuration file is refused | `check-config.test.ts`, three tests |
| Lint section in bunfig.toml is refused | `check-config.test.ts`, `bunfig.toml configures only the formatter` |
| Unnamed exclusion is refused | `check-config.test.ts`, `exclusions are exactly the named ones` |
| Format command leaves excluded files alone | `format-scope.test.ts`; by hand: hash of the fork's file unchanged |
| No oxc packages | `versions.test.ts`, see S1 |
| Every configured rule runs | `lint-rules.test.ts`, test of that name |
| Lint result does not depend on an earlier typecheck | `scripts.test.ts` checks the task shape; by hand in the clone: exit 0 before and after `task lint:types` |
| A file name does not relax the rules | `lint-rules.test.ts`, test of that name |
| Test file in a production folder is refused | `lint-rules.test.ts`, `test code in a production folder is refused…` |
| Test runner import in a production folder is refused | `lint-rules.test.ts`, `a bun:test import…` |
| Commit with a test in a production folder is stopped | `hooks.test.ts` checks the hook; by hand in the clone: commit exits 1, HEAD unchanged |
| Test code stays free in its own folder | `lint-rules.test.ts`, `ordinary names and test folders are not reported` |
| Clean clone passes check | *by hand*: clone, `bun install`, `task check`, exit 0, clean tree |
| Any failing step fails check | `scripts.test.ts`, two tests; by hand with a type error: exit 201 |
| Later steps do not run after a failure | `scripts.test.ts` checks the order; by hand: no test or build output after the type error |
| No root package scripts | `scripts.test.ts`, `root package.json declares no scripts` |
| Package is a workspace | `workspace.test.ts`, `workspaces are linked`; `task build:web` resolves the package |
| Upstream license is kept | `packages/adapter-bun/test/upstream.test.ts`, `readme.test.ts` |
| Vendored files are exempt | `lint-rules.test.ts`, `the fork is not linted`; `format-scope.test.ts`; by hand |
| Exemption is declared in the root configuration | `check-config.test.ts` |
| README documents the fork | `packages/adapter-bun/test/readme.test.ts` |
| Upstream diff is reproducible | `upstream.test.ts` checks hashes; *by hand*: the README command on the tarball with the expected hash lists only the six named files |
| Leaves are callable on their own | `scripts.test.ts`, `lint:rust runs the production rules` |
| Broken scrubbing rule | `crates/pi-acp/src/telemetry.rs`, `a_broken_rule_stops_telemetry` |
| Shipped rules compile | `crates/pi-acp/src/scrub.rs`, `event_vectors_pass`, `log_vectors_pass` |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code, except W1 in decision 4
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code, except W1

| Contract | Result |
|---|---|
| `InvalidRule`, `Scrubber` | matched, `crates/pi-acp/src/scrub.rs` |
| `StartError`, `prepare`, `init` | matched, `crates/pi-acp/src/telemetry.rs` |
| `lintAttributes` | matched, `scripts/lint/rust-attributes.ts:98` |
| `testModules` | **warning W1**, `scripts/lint/rust-attributes.ts:124` |
| `check-rust-attributes.ts`, `lint:rust` | matched, the script and `Taskfile.yml:175-182` |
| `clippy.toml` | matched; it is the deviation recorded in apply.md |
| `bunfig.toml`, `.oxlintrc.json` | matched, contents and order |

**Drift warnings** (non-blocking): W1.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

**Commit range**: `63c7fd2b..5a347888`, 10 commits, then the receipt `692d9f92`

---

## Issues

### CRITICAL

None.

### WARNING

- **W1 (resolved after this report, documents only). Two kinds of test module are treated as production code.** `testModules` leaves out a `#[cfg(test)] mod x;` that has a `path` attribute or is declared inside a block, so a lint attribute in that module's file would be reported. The spec, design decision 4 and the contract say such files are free, and apply.md does not list the difference. It was a deliberate choice in review: it can only report too much, never hide production code. No crate has this layout.
  **Recommendation**: record the limit in the spec, design.md, plan.md and apply.md before archive, and name it in #280, which replaces the check. Done: spec, design.md, plan.md and apply.md now state it; no code changed.
- **W2. `tests/e2e/board-request-count.e2e.ts` can fail on a busy machine.** It failed in one full run and in 1 of 5 repeats while the load was above 100, then passed in the second full run and in 16 of 16 repeats here. The base commit also passed 16 of 16, so it is not shown to predate this change. `untilQuiet` may wait 30 s, which is also the limit of the whole test. This change does not touch the test or the board's requests.
  **Recommendation**: open an issue in the readiness class; #272 covers unit tests only.

### SUGGESTION

- **S1.** `versions.test.ts` looks for oxc packages only in `dependencies` and `devDependencies`. Add `peerDependencies` and `optionalDependencies` in a follow-up.
- **S2 (settled: the owner confirmed all three).** The three rulings in apply.md awaited an answer: `.eslintrc*` and `eslint.config.*`, `.editorconfig`, and `Option::unwrap` passed as a value.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting: W1 is a documentation gap about a safe limit, W2 a load-sensitive test outside this change
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**: run `/opsx-continue` with the worktree as working directory to create the finalize artifact.
