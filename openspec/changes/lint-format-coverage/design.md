## Context

`brainstorm.md` records what was agreed and why. This document covers how. Facts below were tried in this repository at `749c2612` with Bun 1.5.0 and Clippy 0.1.100.

- `bun fmt` and `bun lint` use the nearest configuration file. A nested `.oxlintrc.json` or `.oxfmtrc.json` therefore overrides an `ignorePatterns` entry of the root one.
- `clippy::allow_attributes` reports `#[allow(...)]`, but neither `#![allow(...)]` nor `#[expect(...)]`.
- Clippy without `--all-targets` does not compile `#[cfg(test)]` modules or `crates/*/tests/`.

## Goals / Non-Goals

**Goals:**
- One place declares each exclusion.
- Each new refusal has a test that shows it fails on a deliberate violation.

**Non-Goals:**
- A registry of exceptions, loosened rules, and suppression comments such as `prettier-ignore` (#280). None of those comments exists in production code today.
- Type-aware lint in component scripts (#302).
- Any edit to code under `packages/adapter-bun`.

## Decisions

### 1. Exclusions live in the root configuration, and other files are refused

`packages/adapter-bun/**` goes into `ignorePatterns` of `.oxlintrc.json` and of `[fmt]` in `bunfig.toml`; `packages/packs/bundled/**` only into the latter. The two nested files are deleted.

One repository test compares both ignore lists with the lists in the spec. Another scans the files git tracks or would track for any other configuration or ignore file; the lint fixtures under `tests/repo/fixtures/lint-config/` stay allowed, because their names are only read when passed with `-c`. Tried with Bun 1.5.0, each of these silently narrows a check:

| File | Effect |
| --- | --- |
| `[lint]` in the root `bunfig.toml` | overrides `.oxlintrc.json` |
| Nested `.oxlintrc.json`, `.oxlintrc.jsonc`, `oxlint.config.ts` | replaces the root lint configuration for its folder |
| Nested oxfmt or Prettier configuration | replaces the root format configuration for its folder |
| `prettier` key in any `package.json` | replaces the root format configuration for its folder |
| `.prettierignore` in the root | skips files in `bun fmt` |
| `.eslintignore` anywhere | skips files in `bun lint` |

The repository uses neither Prettier nor ESLint; their files are listed only because Bun reads them. `.eslintrc*` and `eslint.config.*` had no effect beside `.oxlintrc.json`, so the test does not refuse them.

The plugin's folder override for `packages/adapter-bun` in `livespec/no-test-code-in-src` is removed, since the rule no longer sees that package.

### 2. `[fmt]` in `bunfig.toml`, `printWidth = 100`

Without an oxfmt file Bun uses its own defaults, which include Svelte and an 80-column limit. `printWidth = 100` keeps the current width. `bunfig.toml` holds only `[fmt]`: a `[lint]` section would override `.oxlintrc.json`.

Configuration and formatting are two commits of one task. The configuration comes first, because the pre-commit hook runs `task fmt` with whatever configuration is in the tree and would undo formatting committed before it. The hook of the first commit then leaves the 117 formatted files unstaged, and the second commit takes exactly those.

### 3. A second Clippy run for production code

`task lint:rust` runs Clippy twice: the existing run over all targets, then one without `--all-targets` that adds `-F clippy::unwrap_used -F clippy::expect_used -F clippy::allow_attributes`. `forbid` makes `#[allow]` or `#[expect]` of these lints a compile error.

- *`[workspace.lints]` in `Cargo.toml`*: applies to test targets too, where these calls stay free.
- *`allow-unwrap-in-tests` in `clippy.toml`*: tried; it covers `#[test]` functions and test modules but still reports the helpers in `crates/pi-acp/tests/` (113 findings).

Clippy allows `unwrap` and `expect` in constant expressions by default. A root `clippy.toml` sets `allow-unwrap-in-consts` and `allow-expect-in-consts` to `false`; the existing run is not affected, because it does not enable these lints.

### 4. A small attribute check for what Clippy misses

`scripts/lint/check-rust-attributes.ts` reads `crates/*/src/**/*.rs` and `crates/*/build.rs` and refuses every attribute that contains `allow(...)` or `expect(...)`, including through `cfg_attr`. It is split into a pure function over source text and a small command around it, so tests need no files on disk.

- Comments, strings and character literals are blanked first, so text that only mentions an attribute is not reported.
- An item under `#[cfg(test)]` is skipped, with all of its outer attributes, before and after that one. A field, variant or match arm ends at its comma, so the code after it stays checked. When that item is `mod name;`, the module's file and folder are skipped too, unless the module has a `path` attribute or is declared inside a block: its file is then not known from its name, and it stays checked.
- Only the exact form `#[cfg(test)]` counts as test code; anything else is treated as production.

A parser crate would be exact but adds a dependency for a check that #280 replaces.

### 5. The scrubber is a value that telemetry needs in order to start

`scrub.rs` exposes `Scrubber`, whose constructor compiles the rules and returns a `Result`. `telemetry::init` takes a `Scrubber`, so a client without one cannot be built. A failed constructor is handled as an invalid setting is: one line on stderr, telemetry off, adapter serving. Rules, vectors and output stay the same.

- The error has a one-line message of its own and keeps the `regex` error as its source, because that error prints over several lines.
- Reading the settings and building the scrubber move into one function in `telemetry.rs` that receives both inputs, so the failing case is tested without a broken binary. `main.rs` only prints the error.

### 6. The type-aware limit is pinned by a test

A test lints the same script as `.ts` and as `.svelte` and expects the unawaited promise to be reported only in the `.ts` file. When Bun closes the gap the test fails, which prompts updating the spec and closing #302.

## Risks / Trade-offs

- [Formatting changes whitespace that matters in markup] → Bun keeps significant whitespace; the web type check passed on the formatted tree. The unit tests and web build run on it before the commit, and `e2e` runs after merge.
- [Conflicts with open branches] → the formatting is a commit of its own, so a branch can take `main` and run `task fmt`.
- [The attribute check reads text, not syntax] → an attribute produced by a macro is not seen. Accepted until #280.
- [Clippy does not report a method passed as a value, such as `v.map(Option::unwrap)`] → none exists in production code; review covers it.
- [Clippy sees only code compiled for the current OS] → production Rust has no OS-specific code today.
- [Errors in the fork are no longer linted] → its tests, upstream hashes and type checks still run.
- [`task lint:rust` takes longer] → the second run took 1.6 s after a change and 0.4 s cached.
