# Lint and Format Coverage Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** No production file escapes lint or format, except what the owner approved by name.

**Architecture:** Three steps that build on each other. The pi-acp scrubber becomes a value telemetry needs in order to start, which removes the last `expect` from production Rust. `task lint:rust` then gains a second Clippy run and a small attribute check. Last, exclusions and format settings move to the root configuration and the repository is formatted once.

**Tech Stack:** Bun 1.5.0 (`bun lint`, `bun fmt`, `bun test`), go-task, Rust 2024 with Clippy, `regex`, `thiserror`.

## Global Constraints

- No new dependency, no entry in `lint/exceptions.json`, no suppression comment, no test retry, no timeout above the 30 s of `task test:unit`.
- Run repository tests as `bun test --timeout=30000 <file>`, the limit `task test:unit` uses.
- No file under `packages/adapter-bun` changes, except deleting `.oxlintrc.json` and `.oxfmtrc.json` and editing `README.md`.
- No file under `packages/packs/bundled` changes.
- `bun lint` and `bun fmt` always get `--no-script`.
- `bunfig.toml` holds only `[fmt]`, with `printWidth = 100`.
- English conventional commits that pass the hooks; never `--no-verify`.
- Follow `~/.agents/skills/coding-standards/SKILL.md`; use `rust-best-practices` for Task 1.

## Review Focus

1. A Rust lifetime (`'a`), a char literal (`'"'`) or a raw string (`r#"…"#`) before an attribute → the attribute is still found. Test in Task 2.
2. An attribute split over several lines, or with a lint list and a `reason` → reported once, at its first line. Test in Task 2.
3. A `#[cfg(test)]` item with further attributes between it and its body, such as `#[allow(dead_code)]` → treated as test code. Test in Task 2.
4. Telemetry without a DSN → the rules are not compiled and nothing is printed. Test in Task 1.
5. A configuration file that is new and not committed yet → the guard already refuses it. Test in Task 3.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `scrub::InvalidRule` | new | `#[derive(Debug, thiserror::Error)] #[error("invalid scrubbing rule")] pub struct InvalidRule(#[from] regex::Error);` | no |
| `scrub::Scrubber` | new | `pub fn new() -> Result<Self, InvalidRule>`; `pub fn scrub_value(&self, value: &mut Value)`; `pub fn scrub_log(&self, log: &mut Log)`; `pub(crate) fn compile(keys: &[&str], strings: &[&str]) -> Result<Self, InvalidRule>`. Replaces the free functions `scrub_value` and `scrub_log` | no |
| `telemetry::StartError` | new | `#[derive(Debug, thiserror::Error)] pub enum StartError { #[error(transparent)] Var(#[from] InvalidVar), #[error(transparent)] Rule(#[from] InvalidRule) }` | no |
| `telemetry::prepare` | new | `pub fn prepare(env: impl Fn(&str) -> Option<String>, scrubber: impl FnOnce() -> Result<Scrubber, InvalidRule>) -> Result<Option<(Settings, Scrubber)>, StartError>`; `Ok(None)` without a DSN, and then `scrubber` is not called | no |
| `telemetry::init` | modified | `pub fn init(settings: Settings, scrubber: Scrubber) -> Guard` | no |
| `lintAttributes` (`scripts/lint/rust-attributes.ts`) | new | `(source: string) => LintAttribute[]`, `type LintAttribute = { readonly line: number; readonly text: string }`; `line` is 1-based and `text` is the attribute with whitespace runs collapsed to one space | no |
| `testModules` (`scripts/lint/rust-attributes.ts`) | new | `(source: string) => string[]`; names `x` of every `#[cfg(test)] mod x;`, with any visibility and other attributes in between, except one with a `path` attribute or declared inside a block (changed after the Task 2 review: such a name could exempt a production file) | no |
| `scripts/lint/check-rust-attributes.ts` | new | `bun scripts/lint/check-rust-attributes.ts [root]`, `root` defaults to the working directory; prints `<file>:<line>: lint attribute in production code: <text>` per finding on stderr, exits 1 if there is any, else 0 | no |
| `lint:rust` task | modified | `deps: [deps:node]`; commands in order: `cargo fmt --all -- --check`; `cargo clippy --workspace --all-targets -- -D warnings`; `cargo clippy --workspace -- -D warnings -F clippy::unwrap_used -F clippy::expect_used -F clippy::allow_attributes`; `bun scripts/lint/check-rust-attributes.ts` | no |
| `clippy.toml` | new | `allow-unwrap-in-consts = false`, `allow-expect-in-consts = false`. Added after the whole-branch review: by default Clippy skips constant expressions | no |
| `bunfig.toml` | new | `[fmt]` with `printWidth = 100` and `ignorePatterns`, in this order: `docs/**`, `openspec/**`, `LICENSE.md`, `packages/adapter-bun/**`, `packages/packs/bundled/**`, `packages/durable-docs/tests/domain/fixtures/**`, `packages/forge/tests/fixtures/**`, `tests/repo/fixtures/remote-files/**`, `tests/repo/fixtures/typecheck-error/**` | no |
| `.oxlintrc.json` | modified | `ignorePatterns`: `packages/adapter-bun/**` first, then the three existing fixture patterns | no |

---

## Task 1: Scrubber compiled at telemetry start — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `crates/pi-acp/src/scrub.rs`, `crates/pi-acp/src/telemetry.rs`, `crates/pi-acp/src/main.rs`
- Test: the `#[cfg(test)]` modules of `scrub.rs` and `telemetry.rs`; `crates/pi-acp/tests/telemetry.rs` runs unchanged

**Interfaces:**
- Produces: `Scrubber`, `InvalidRule`, `StartError`, `prepare`, `init`, and production Rust without `expect`.

- [ ] **Step 1:** Write failing tests in `scrub.rs`:

  ```rust
  #[test]
  fn broken_rules_are_refused_in_one_line() {
      for built in [Scrubber::compile(&["("], &[]), Scrubber::compile(&[], &["("])] {
          let error = built.err().expect("a broken rule is refused");
          assert_eq!(error.to_string(), "invalid scrubbing rule");
          assert!(std::error::Error::source(&error).is_some());
      }
  }
  ```

  Change the vector tests and `scrubbing_is_idempotent` to build one `Scrubber::new().expect("shipped rules compile")` and call its methods. Expected values stay as they are.
- [ ] **Step 2:** Write failing tests in `telemetry.rs`:
  - `a_broken_rule_stops_telemetry`: `prepare(env(&[(DSN_VAR, DSN)]), || Scrubber::compile(&["("], &[]))` is an error whose text is `invalid scrubbing rule`.
  - `an_invalid_variable_stops_telemetry`: with `(TRACES_SAMPLE_RATE_VAR, "2")` the text is `invalid PI_ACP_SENTRY_TRACES_SAMPLE_RATE`.
  - `without_a_dsn_the_rules_are_not_compiled`: `prepare(env(&[]), || panic!("compiled"))` is `Ok(None)`; assert with `matches!`.
- [ ] **Step 3:** Run `cargo test -p pi-acp --bin pi-acp`. Expected: does not compile, `Scrubber` and `prepare` are missing.
- [ ] **Step 4:** Implement `Scrubber` in `scrub.rs`. `keys` is a `RegexSet`, `strings` a `Vec<Regex>`; keep the six patterns byte for byte and replace every string match with `FILTERED`. `walk`, `scrub_string` and `is_filtered_key` become private methods. Remove both `LazyLock` statics.
- [ ] **Step 5:** Implement `prepare` and `StartError` in `telemetry.rs`. Pass an `Arc<Scrubber>` from `init` through `build_options`, `client_options`, `scrub_event`, `prepare_log`, `scrub_transaction`, `scrubbed`, `ScrubbingTransportFactory` and `ScrubbingTransport`. Existing tests get the scrubber from one helper.
- [ ] **Step 6:** In `main.rs`, `start_telemetry` calls `telemetry::prepare(|k| std::env::var(k).ok(), scrub::Scrubber::new)`: `init` on `Some`, nothing on `None`, and on an error `eprintln!("pi-acp: telemetry disabled: {e}")`.
- [ ] **Step 7:** Run `cargo test --workspace`. Expected: all pass, `invalid_sample_rate_disables_telemetry` in `crates/pi-acp/tests/telemetry.rs` included.
- [ ] **Step 8:** Run `cargo clippy --workspace -- -D warnings -F clippy::unwrap_used -F clippy::expect_used -F clippy::allow_attributes`. Expected: exit 0.
- [ ] **Step 9:** Commit: `refactor(pi-acp): compile the scrubbing rules before telemetry starts (#277)`.

---

## Task 2: Rust production rules — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Create: `scripts/lint/rust-attributes.ts`, `scripts/lint/check-rust-attributes.ts`, `tests/repo/rust-rules.test.ts`
- Modify: `Taskfile.yml`, `AGENTS.md`, `tests/repo/scripts.test.ts`, `tests/repo/agents-md.test.ts`

**Interfaces:**
- Consumes: production Rust without `expect` (Task 1).
- Produces: `lintAttributes`, `testModules`, the check command, the new `lint:rust`.

- [ ] **Step 1:** Write failing tests of `lintAttributes` in `tests/repo/rust-rules.test.ts`, comparing the full result:

  | Source | Result |
  |---|---|
  | `#[allow(dead_code)]\nfn a() {}` | line 1, `#[allow(dead_code)]` |
  | `#![allow(dead_code)]` | line 1, `#![allow(dead_code)]` |
  | `#[expect(dead_code)]\nfn a() {}` | line 1 |
  | `#[cfg_attr(unix, allow(dead_code))]\nfn a() {}` and the same with `test` as the condition | line 1 |
  | `fn a() {}\n#[allow(\n    dead_code,\n    reason = "x"\n)]\nfn b() {}` | line 2, `#[allow( dead_code, reason = "x" )]` |
  | `fn a<'a>(x: &'a str) -> char { '"' }\n#[allow(dead_code)]\nfn b() {}` | line 2 |
  | `const A: &str = r#"" #[allow(dead_code)]"#;` | none |
  | `// #[allow(dead_code)]`, `/* /* */ #[allow(dead_code)] */`, `const A: &str = "\" #[allow(dead_code)]";` | none |
  | `#[cfg(test)]\nmod tests {\n    #[allow(dead_code)]\n    fn a() {}\n}\n#[allow(dead_code)]\nfn b() {}` | line 6 only |
  | `#[cfg(test)]\n#[allow(dead_code)]\nfn a() { let _ = "}"; }\n#[allow(dead_code)]\nfn b() {}` | line 4 only |
  | `#[cfg(all(test, unix))]\nmod a { #[allow(dead_code)] fn b() {} }` | line 2 |
  | `#[allow(dead_code)]\n#[cfg(test)]\nfn a() {}` | none |
  | `struct A {\n    #[cfg(test)]\n    a: u8,\n    #[allow(dead_code)]\n    b: u8,\n}` | line 4 only |
  | `#[cfg(test)]\nfn a<A, B>(x: [u8; 4]) { #[allow(dead_code)] fn b() {} }` | none |
  | `fn a() { let r#type = 1; }\n#[allow(dead_code)]\nfn b() {}` | line 2 |
  | `#[derive(Debug)]\n#[doc = "allow(x)"]\nstruct A;` | none |

  `testModules("#[cfg(test)]\nmod a;\nmod b;\n#[cfg(test)]\nmod c { }\n#[cfg(test)]\n#[rustfmt::skip]\npub(crate) mod d;")` is `["a", "d"]`.
- [ ] **Step 2:** Run `bun test tests/repo/rust-rules.test.ts`. Expected: fails, the module is missing.
- [ ] **Step 3:** Implement `scripts/lint/rust-attributes.ts` in three small functions: blank comments (nested block comments too), strings, raw strings and char literals with spaces while keeping newlines and offsets; list attributes by matching brackets on the blanked text; find the range of each item under exactly `#[cfg(test)]`. `r#name` is an identifier, not a raw string.

  The range starts at the first of the item's adjacent outer attributes. Depth counts `()`, `[]` and `{}` together. It ends at the first `;` at depth 0, at the `}` that closes a block opened at depth 0, or before the closing bracket of the enclosing block. If what follows the attributes and an optional visibility is not an item keyword (`fn`, `mod`, `struct`, `enum`, `union`, `trait`, `impl`, `use`, `const`, `static`, `type`, `unsafe`, `async`, `extern`, `macro_rules`), it is a field, variant, arm or statement, and a `,` at depth 0 ends it too.

  An attribute is a finding when its blanked text matches `/\b(?:allow|expect)\s*\(/` and it lies in no test range. `text` comes from the original source.
- [ ] **Step 4:** Run the tests. Expected: pass.
- [ ] **Step 5:** Write failing tests of the command in a temporary root:
  - `crates/a/src/main.rs` with `#[cfg(test)]\nmod helpers;`, and `crates/a/src/helpers.rs`, `crates/a/src/helpers/deep.rs`, `crates/a/tests/t.rs` and `crates/a/tests/common/mod.rs` each with `#![allow(dead_code)]` → exit 0, empty stderr.
  - Add `crates/a/src/bin/tool.rs` with `#![allow(dead_code)]` and `crates/a/build.rs` with `#[allow(dead_code)]\nfn main() {}` → exit 1, and stderr is exactly the two lines `crates/a/build.rs:1: lint attribute in production code: #[allow(dead_code)]` and `crates/a/src/bin/tool.rs:1: lint attribute in production code: #![allow(dead_code)]`.
- [ ] **Step 6:** Implement `scripts/lint/check-rust-attributes.ts`: scan `crates/*/src/**/*.rs` and `crates/*/build.rs` under `root`, sorted. A test module `x` of `main.rs`, `lib.rs`, `mod.rs` or `src/bin/<file>.rs` is `x.rs` and `x/` in the same folder; of any other `foo.rs` it is `foo/x.rs` and `foo/x/`. Skip those files. Cover the last form with `src/foo.rs` holding `#[cfg(test)]\nmod x;` and `src/foo/x.rs` holding `#![allow(dead_code)]`, which passes. Run the tests. Expected: pass.
- [ ] **Step 7:** Write failing tests that read `Taskfile.yml`, take every `lint:rust` command starting with `cargo clippy`, and run each in a temporary crate (`edition = "2024"`, own empty `[workspace]`, no dependencies, one shared `CARGO_TARGET_DIR` in a temporary folder). Each case is a test of its own and sets no timeout. A case passes when every command exits 0:

  | `src/lib.rs` | Result |
  |---|---|
  | `pub fn f(v: Option<u8>) -> u8 { v.unwrap() }` | fails, names `src/lib.rs` |
  | the same with `v.expect("x")` | fails |
  | `pub fn f(v: Result<u8, u8>) -> u8 { v.unwrap_err() }`, and with `v.expect_err("x")` | fails |
  | clean, with `fn one() -> Option<u8> { Some(1) }` and `fn main() { one().unwrap(); }` in `src/bin/tool.rs`, and the same in `build.rs` | fails, names that file |
  | the first under `#[allow(clippy::unwrap_used)]`, and under `#[expect(clippy::unwrap_used)]` | fails |
  | a `#[cfg(test)]` module and `tests/t.rs`, both with a test that calls `one().unwrap()` on the same helper | passes |

  Never unwrap a literal such as `Some(1)`: a default Clippy lint refuses that already, so the case would not prove the new run.

- [ ] **Step 8:** In `tests/repo/scripts.test.ts`, add `lint:rust runs the production rules`: `cmdText(taskOf("lint:rust")).split("\n")` equals the four commands of the contract. Run both files. Expected: the new test and the `unwrap` cases fail.
- [ ] **Step 9:** Change `lint:rust` in `Taskfile.yml` to the contract; its `desc` becomes `Check Rust formatting, run clippy and apply the production rules`. Run both files, then `task lint:rust`. Expected: pass, exit 0.
- [ ] **Step 10:** Add the test `Rust production rules` to `tests/repo/agents-md.test.ts`, expecting `unwrap`, `#[cfg(test)]` and `task lint:rust` in `AGENTS.md`. Then add this convention after the lint one: ``- Rust: `task lint:rust` refuses `unwrap`, `expect` and lint attributes (`#[allow]`, `#[expect]`, also through `cfg_attr`) in production code: `crates/*/src/` and `build.rs`. Items under `#[cfg(test)]` and `crates/*/tests/` are free.`` Run the file. Expected: pass.
- [ ] **Step 11:** Commit: `feat(repo-scaffold): refuse unwrap, expect and lint attributes in production Rust (#277)`.

---

## Task 3: Exemptions, format configuration and one-time formatting — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7
**Difficulty:** Normal
**Blocked by:** Task 2

**Files:**
- Create: `bunfig.toml`, `tests/repo/check-config.test.ts`
- Delete: `.oxfmtrc.json`, `packages/adapter-bun/.oxfmtrc.json`, `packages/adapter-bun/.oxlintrc.json`
- Modify: `.oxlintrc.json`, `scripts/lint/livespec-plugin.ts`, `tests/repo/format-scope.test.ts`, `tests/repo/lint-rules.test.ts`, `tests/repo/scripts.test.ts`, `tests/repo/agents-md.test.ts`, `packages/adapter-bun/README.md`, `AGENTS.md`
- Modify by formatting only: 77 `.svelte` files under `apps/web/src` and 40 `.ts` files under `apps/`, `packages/` and `tests/`

**Interfaces:**
- Consumes: nothing from Task 2 but its edits to `AGENTS.md` and `tests/repo/scripts.test.ts`.
- Produces: the final root configuration.

- [ ] **Step 1:** Write failing tests in `tests/repo/check-config.test.ts`:
  - `exclusions are exactly the named ones`: `ignorePatterns` of `.oxlintrc.json`, and of `fmt` in `bunfig.toml` parsed with `Bun.TOML.parse`, equal the contract lists.
  - `bunfig.toml configures only the formatter`: its keys are `["fmt"]`.
  - `no other file configures lint or format`: run `strayConfigFiles` over `git ls-files -z --cached --others --exclude-standard` with files that no longer exist left out; expect `[]`. Also expect no `prettier` key in any listed `package.json`.
  - `stray configuration files are recognised`: `strayConfigFiles(["bunfig.toml", ".oxlintrc.json", "tests/repo/fixtures/lint-config/production.oxlintrc.json", "a.ts"])` is `[]`, and each of these alone is returned: `packages/a/bunfig.toml`, `packages/a/.oxlintrc.json`, `.oxlintrc.jsonc`, `packages/a/oxlint.config.ts`, `.oxfmtrc.json`, `packages/a/.oxfmtrc.jsonc`, `oxfmt.config.ts`, `.prettierrc`, `packages/a/.prettierrc.json`, `prettier.config.js`, `.prettierignore`, `packages/a/.eslintignore`.

  `strayConfigFiles(files: readonly string[]): string[]` lives in the test file. It allows the paths `bunfig.toml` and `.oxlintrc.json`, and returns every other path whose base name is `bunfig.toml`, `.eslintignore` or `.prettierignore`, or starts with `.oxlintrc`, `.oxfmtrc`, `oxlint.config.`, `oxfmt.config.`, `.prettierrc` or `prettier.config.`. The fixture configurations are named `<name>.oxlintrc.json` and do not match.
- [ ] **Step 2:** Rewrite `tests/repo/format-scope.test.ts` to copy `bunfig.toml` into a temporary folder. `bun fmt --no-script --check` there exits non-zero and lists `scripts/a.ts`, `notes.md` and `apps/web/src/A.svelte`; it does not list `docs/a.md`, `openspec/a.md`, `LICENSE.md`, `packages/adapter-bun/src/a.js` or `packages/packs/bundled/x/SKILL.md`, all of them unformatted. Then `bun fmt --no-script` rewrites `A.svelte`, leaves the two vendored files byte for byte, and a second `--check` exits 0.
- [ ] **Step 3:** In `tests/repo/lint-rules.test.ts`:
  - Delete `the fork's tests get the same relaxed rules`, and the `packages/adapter-bun` entries in `test code in a production folder is refused with the folder it belongs in` and `ordinary names and test folders are not reported`; the first then expects `names.length + 1` findings.
  - Add `the fork is not linted`: `lintTree` with the repository's configuration, `jsPlugins` made absolute as in `a file name does not relax the rules`, and `debugger;` in `packages/adapter-bun/src/handler.js`, `packages/adapter-bun/test/a.test.ts` and `packages/a/src/a.ts` reports only the last.
  - Add `type-aware rules do not run in a component script`: in a temporary folder with a `tsconfig.json` (`strict`, `include: ["src"]`) and an `.oxlintrc.json` with `plugins: ["typescript"]` and the rules `typescript/no-floating-promises` and `typescript/no-non-null-assertion` as errors, put the script below in `src/a.ts` and, inside `<script lang="ts">`, in `src/A.svelte`, and run `bun lint --no-script --type-aware -f unix .`. Both files are reported for `no-non-null-assertion`, only `src/a.ts` for `no-floating-promises`. Above the test: `/** Pins a limit of bun lint; when it fails, update repo-scaffold and close #302. */`

    ```ts
    const load = async (): Promise<number> => 1;
    load();
    const names = new Map<string, string>();
    console.log(names.get("a")!);
    ```

- [ ] **Step 4:** In `tests/repo/scripts.test.ts`, the fixture test reads `bunfig.toml` instead of `.oxfmtrc.json`. Run the four test files. Expected: the new configuration tests fail; the type-aware test passes at once, because it records today's behaviour.
- [ ] **Step 5:** Create `bunfig.toml`, edit `.oxlintrc.json`, delete the three configuration files, and remove `TEST_FOLDER_OVERRIDES` from `scripts/lint/livespec-plugin.ts` together with its use. Run the four files again. Expected: pass.
- [ ] **Step 6:** In `packages/adapter-bun/README.md`, the paragraph after the table becomes: ``` `README.md`, `test/` and `virtual-entry.d.ts` are fork-only and not part of the upstream diff. The repository's root configuration exempts this package from lint and format, so that it stays close to upstream for rebasing. ``` Remove `-x .oxfmtrc.json -x .oxlintrc.json` from the `diff` command, and follow the README once to check that the diff lists only the named files. Run `bun test packages/adapter-bun/test/readme.test.ts packages/adapter-bun/test/upstream.test.ts`. Expected: pass.
- [ ] **Step 7:** In `AGENTS.md`, replace the sentence that names both configuration files with: ``- `bun lint` reads `.oxlintrc.json` and `bun fmt` reads `[fmt]` in `bunfig.toml`; always pass `--no-script`. Exclusions live only in these two root files and need the owner's approval; `packages/adapter-bun` is exempt from both checks.`` Keep the sentence about editors. Extend `tests/repo/agents-md.test.ts` with a test that expects `bunfig.toml` and does not find `.oxfmtrc`; it fails before the edit and passes after (`bun test tests/repo/agents-md.test.ts`).
- [ ] **Step 8:** Stage exactly the files of Steps 1 to 7 and commit: `build(repo-scaffold): move format settings to bunfig.toml and exempt the fork in the root (#277)`. The hook formats the rest of the tree and leaves it unstaged.
- [ ] **Step 9:** Run `task fmt`, then check: `git diff --stat` shows only `.svelte` and `.ts` files, about 117; `git status --short packages/adapter-bun packages/packs/bundled` is empty; `task lint:format` exits 0. If `main` moved and the count differs, record the new count.
- [ ] **Step 10:** Run `task lint`, `task test` and `task build:web` on the formatted tree. Expected: exit 0. The guards that match whole code lines passed on the formatted tree at `749c2612`. If a newer `main` makes one fail because a line was wrapped, update that line in the guard's list in the formatting commit; an entry of `lint/exceptions.json` needs the owner first.
- [ ] **Step 11:** Commit the formatting alone: `style: format the repository with bun fmt's own style (#277)`.
- [ ] **Step 12:** Run `task check`. Then show each criterion on a deliberate violation and restore the file after each: `<div   ></div >` in a new component fails `task lint:format`; `.unwrap()` in `crates/pi-acp/src/usage.rs` fails `task lint:rust`; the same call in its test module passes; `debugger;` in `packages/adapter-bun/src/handler.js` is not reported by `task lint:ts`. End with an empty `git status --short`.
- [ ] **Step 13:** If `CHROME_HEADLESS_SHELL_PATH` is set, run `task e2e`; otherwise record that it runs after merge.

---

## Scenario → test

**repo-scaffold**

- Unwrap in production code fails lint → `tests/repo/rust-rules.test.ts`, Task 2 Step 7, with constant expressions added in the final fix wave
- Unwrap in test code passes → Task 2 Step 7
- Suppressed unwrap still fails → Task 2 Step 7
- Lint attribute in production code fails lint → Task 2 Steps 1 and 5
- Lint attribute in test code passes → Task 2 Steps 1 and 5
- Text that mentions an attribute passes → Task 2 Step 1
- Lint error fails lint → `lint-rules.test.ts`, `the fork is not linted` (the file outside the exclusions)
- Unformatted file fails format check → `format-scope.test.ts`, Task 3 Step 2
- Docs and license are not format-checked → Task 3 Step 2
- Lint error in a component script fails lint → `lint-rules.test.ts`, `a lint error in a component script is reported` (existing)
- Type-aware rules do not run in a component script → Task 3 Step 3
- Unformatted component fails format check → Task 3 Step 2
- Format command writes components → Task 3 Step 2
- Vendored pack text is not format-checked → Task 3 Step 2
- Stray configuration file is refused → `check-config.test.ts`, Task 3 Step 1
- Lint section in bunfig.toml is refused → Task 3 Step 1
- Unnamed exclusion is refused → Task 3 Step 1
- Format command leaves excluded files alone → Task 3 Step 2
- No oxc packages → `versions.test.ts` (existing)
- Every configured rule runs → `lint-rules.test.ts`, `every configured rule runs` (existing)
- Lint result does not depend on an earlier typecheck → `scripts.test.ts`, `tasks that read SvelteKit's generated types sync them first` (existing)
- A file name does not relax the rules → `lint-rules.test.ts` (existing)
- Test file in a production folder is refused → `lint-rules.test.ts` (existing, edited in Task 3 Step 3)
- Test runner import in a production folder is refused → `lint-rules.test.ts` (existing)
- Commit with a test in a production folder is stopped → `hooks.test.ts`, `hooks run the local gate` (existing), with the lint rule tests
- Test code stays free in its own folder → `lint-rules.test.ts`, `ordinary names and test folders are not reported` (existing, edited in Task 3 Step 3)

**adapter-bun-fork**

- Package is a workspace → checked by `bun install` and `task build:web`, Task 3 Step 10
- Upstream license is kept → `packages/adapter-bun/test/upstream.test.ts` and `readme.test.ts` (existing)
- Vendored files are exempt → Task 3 Steps 2 and 3
- Exemption is declared in the root configuration → Task 3 Step 1
- README documents the fork → `readme.test.ts` (existing)
- Upstream diff is reproducible → `upstream.test.ts` (existing), and the README command run once by hand in Task 3 Step 6

**ci-pipeline**

- Leaves are callable on their own → `scripts.test.ts`, Task 2 Step 8

**observability**

- Broken scrubbing rule → `telemetry.rs`, `a_broken_rule_stops_telemetry`, Task 1 Step 2; serving after a failed start → `crates/pi-acp/tests/telemetry.rs`, `invalid_sample_rate_disables_telemetry` (same error path)
- Shipped rules compile → `scrub.rs` vector tests, Task 1 Step 1
