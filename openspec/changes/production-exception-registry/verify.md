# Verification Report

**Change**: `production-exception-registry`
**Verified at**: `2026-12-27 13:08`
**Iteration**: `5`
**Verifier**: parent session, with independent evidence from `superspec.verifier`

**Outcome: FAIL.** Two gaps break a MUST of this change and nothing records them (C1, C2). This was the last iteration of the loop, so the owner decides how to go on.

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

```text
openspec validate production-exception-registry --strict
Change 'production-exception-registry' is valid   (exit 0)
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 26 of 26

---

## 3. Requirement Evidence

- [ ] ADDED / MODIFIED: 13 of 17 pass; four fail through C1, C2, W1, W2, W3 and W4
- [x] REMOVED: not applicable, no requirement is removed
- [x] RENAMED: behaviour kept under the new name; C1 is a defect of the new way to approve

Paths are under `scripts/lint/` unless shown otherwise.

| # | Requirement | Status | Implementation |
|---|---|---|---|
| 1 | Exception registry | Pass | `check-exceptions.ts:11-23`, `exceptions/registry.ts:103-137`, `exceptions/kinds.ts:11-37` |
| 2 | Registry entries | Pass | `exceptions/registry.ts:26-91, 103-137` |
| 3 | Scope of the exception check | Pass | `exceptions/project.ts:82-119`, `exceptions/rust.ts:112-127` |
| 4 | Suppression directives need approval | Pass | `exceptions/directives.ts:8-28, 188-194` |
| 5 | Directives that cannot be approved | Pass | `exceptions/directives.ts:29-70, 146-156` |
| 6 | Approved directives cover a whole statement | Pass | `exceptions/directives.ts:116-156`, `exceptions/whole-line.ts:35-47` |
| 7 | Recorded strict level | Pass | `lint/strict-level.json`, `exceptions/strict-level.ts:4-32` |
| 8 | Loosened configuration needs approval | **Fail** (C2) | `exceptions/typecheck-config.ts:91-149`, `lint-config.ts:225-249`, `tool-config.ts:25-73` |
| 9 | Looser lint settings | Pass | `exceptions/lint-config.ts:36-249` |
| 10 | Configuration outside the known files | **Fail** (W1) | `exceptions/tool-config.ts:10-20, 75-81` |
| 11 | Files that the tools skip are refused | Pass | `exceptions/format-config.ts:75-118` |
| 12 | Configuration that cannot be approved | Pass as written (names `tsconfig` only; see C2) | `exceptions/typecheck-config.ts:113-129`, `tool-config.ts:83-94` |
| 13 | Single quality command (MODIFIED) | Pass (static) | `Taskfile.yml:19, 75, 188` |
| 14 | Contributor conventions (MODIFIED) | Pass | `AGENTS.md:5-26, 28-46, 48-70`, `.gitignore` |
| 15 | Lint attributes in Rust production code (RENAMED, MODIFIED) | **Fail** (C1, W3) | `rust-attributes.ts:235-260`, `exceptions/rust.ts:96-127` |
| 16 | Lint and format checks (MODIFIED) | **Fail** (W1, W2, W4) | `.oxlintrc.json`, `bunfig.toml`, `livespec-plugin.ts`, `exceptions/format-config.ts:31-72` |
| 17 | Grouped task names (`ci-pipeline`, MODIFIED) | Pass | `Taskfile.yml:75, 188` |

**Renamed requirement:** the old behaviour is kept under the new name, as modified.
- `allow` and `expect` are still reported, outer, inner and through `cfg_attr`.
- Test code stays free.
- The report moved to `lint:exceptions`, which is still inside `task lint`.
- Outer `expect` and `rustfmt::skip` can now be approved; C1 is a defect in that new approval path.

---

## 4. Scenario Coverage

- [ ] Every scenario maps to a test: 83 scenarios, one without a test (W5, #439)
- [x] The project test command was run fresh in this step

**Test command**: `task check` on `a2082b0e`, clean tree, run twice

| Run | Exit | Unit tests | Load average |
|---|---|---|---|
| 1 | 201 | 13059 pass, 4 skip, 1 fail | 11 at the start, 74 at the end |
| 2 | 0 | 13060 pass, 4 skip, 0 fail | 9 to 13 |

Rust in both: 268 passed, 0 failed, 3 ignored. The failure of run 1 is "Merged on the forge during a push (rebase)" in `shipping-real-git.e2e.test.ts`, stopped at its 30 s limit. #441 tracks exactly this test. This change does not touch the code under test, and alone the test passed twice in 5 to 6 s.

The checker alone, `bun scripts/lint/check-exceptions.ts`: exit 0, no output.

**Files** (all end in `.test.ts`):
- In `tests/repo/exceptions/`: CK `check`, RG `registry`, DR `directives`, WL `whole-line`, LC `lint-config`, TC `typecheck-config`, TL `tool-config`, FC `format-config`, RS `rust`.
- In `tests/repo/`: RR `rust-rules`, LR `lint-rules`, FS `format-scope`, SC `scripts`, GI `gitignore`, AG `agents-md`, VS `versions`, HK `hooks`.

**Marks:** ✅ covered, ◐ partial or structural, ✗ no test.

| # | Scenario | Test (file and full name) | |
|---|---|---|---|
| 1 | Disabling the old rule does not help | CK "the acceptance example fails" | ✅ |
| 2 | Approved exception passes | RG "compare: a finding with its entry is approved" | ✅ |
| 3 | Entry that matches nothing fails | CK "an entry that matches nothing fails" | ✅ |
| 4 | Changed code drops the approval | CK "an approved expect passes, and fails once its item changes"; RG "compare: changed content leaves both the finding and the entry unmatched" | ✅ (C1 case untested) |
| 5 | An edit elsewhere keeps the approval | RG "compare: the line number does not affect approval" | ✅ |
| 6 | A copy needs its own entry | RG "compare: two findings need two entries" | ✅ |
| 7 | Malformed entry fails | RG "parseEntries reports a missing reason", "parseEntries reports a blank approvedBy", "parseEntries reports an unknown field", "parseEntries reports a kind that is not registered"; CK "a malformed entry fails" | ✅ |
| 8 | Test code suppresses checks freely | CK "the same example in a test file passes" | ✅ |
| 9 | Script is production code | CK "a script is checked" | ✅ |
| 10 | Suppression without an entry fails | CK "content over several lines is reported on one line, escaped as in the registry"; DR "the reported line is the 1-based line of the directive" | ✅ |
| 11 | Type check directive in any comment form | DR "@ts-ignore after a line comment", "@ts-expect-error after a triple slash", "@ts-ignore inside a one-line block comment", "@ts-expect-error inside a JSDoc comment", "@ts-ignore on line 3 of a block comment" | ✅ |
| 12 | Suppression in component markup | DR "svelte-ignore in markup has no fixed end", "prettier-ignore in svelte markup has no fixed end" | ✅ |
| 13 | Formatter directive | DR "prettier-ignore in ts has no fixed end", "prettier-ignore in css has no fixed end" | ✅ |
| 14 | Every formatted file type is read | DR "prettier-ignore in a.htm is reported", "prettier-ignore in a.scss is reported", "prettier-ignore in a.less is reported" | ✅ |
| 15 | Text about a directive passes | DR "a documented directive name is not a directive" | ✅ |
| 16 | Whole-file directive cannot be approved | DR "whole-file oxlint-disable covers the rest of the file", "@ts-nocheck covers the rest of the file"; RG "compare: a refused finding is reported even with its entry" | ✅ |
| 17 | Directive without a rule cannot be approved | DR "next-line directive without a rule name", "oxlint-disable-next-line with \"--why\" names no rule", "go nolint naming all" | ✅ |
| 18 | Directive over several lines cannot be approved | DR "oxlint-disable-line in a.ts is refused when its comment closes on a later row", "oxlint-disable-line in a.ts is refused when its comment opens on an earlier row", "a next-line comment over several rows is refused" | ✅ |
| 19 | Statement over several lines cannot be approved | WL "a line that may go on cannot be approved: export const x = raw as {" | ✅ |
| 20 | Directive beside code cannot be approved | DR "in a.ts a comment beside other text cannot be approved: \"/* oxlint-disable-next-line a */ const b = raw as {\n  k: string;\""; DR "in a.ts a comment beside other text cannot be approved: \"f(); // @ts-ignore\ng();\"" | ✅ |
| 21 | New rule must join the strict level | LC "the strict level holds every configured rule" | ✅ |
| 22 | New exclusion fails | CK "an ignore pattern fails without an entry and passes with one", "a [fmt] exclusion fails and names the file" | ✅ |
| 23 | New test pattern fails | CK "a test pattern fails without an entry and passes with one" | ✅ |
| 24 | Loosened type check fails | TC "against a level: a false option", "against a level: each exclude pattern", "skipLibCheck is reported when it is loose, with and without a level", "outDir is reported, with and without a level" | ✅ |
| 25 | Loosened Clippy settings fail | TL "clippy.toml: a loosened value", "Cargo.toml: \"[lints.rust]\ndead_code = \\\"allow\\\"\n\"" | ✅ |
| 26 | Tightening needs no approval | LC "a rule outside the level set to \"error\" without options is accepted"; CK "an ignore pattern removed with its entry passes" | ◐ |
| 27 | Rule turned off fails | LC "the rule set to \"off\" is off", "the rule set to \"warn\" is warn", "a rule removed from the configuration is missing", "a rule with other options is reported with its value" | ✅ |
| 28 | Rule turned off under another spelling fails | LC "a second spelling of a rule set to off is reported" | ✅ |
| 29 | Rule enabled by a category turned off fails | LC "a rule enabled only by a category is reported when it is turned off" | ✅ |
| 30 | Rule relaxed for production files fails | LC "an override for a pattern outside testFiles that turns a rule off is reported" | ✅ |
| 31 | Plugin or category lowered fails | LC "a missing plugin is reported", "a category lowered below the level is reported" | ✅ |
| 32 | Unknown lint key fails | LC "a top-level key the checker does not know is reported" | ✅ |
| 33 | Rule relaxed for test code passes | LC "an override for a pattern in testFiles that turns rules off is accepted" | ✅ |
| 34 | New rule with options must join the strict level | LC "a rule outside the level with options is reported with its value" | ✅ |
| 35 | Extra tool configuration fails | TL "a further configuration file is reported with its text: .golangci.yml" (and the other rows of that table) | ✅ |
| 36 | Ignored tracked file is refused | FC "a tracked file that git ignores is refused" | ✅ |
| 37 | File name that lint skips is refused | FC "a production file whose name bun lint skips is refused" | ✅ |
| 38 | Unnamed type check configuration is refused | TC "a nested packages/x/src/tsconfig.json the strict level does not name is refused" | ✅ |
| 39 | Svelte warning filter is refused | TL "a Svelte warning filter is refused: warningFilter" | ✅ |
| 40 | Clean clone passes check | command `bun install && task check` (parent runs `task check`) | ◐ |
| 41 | Any failing step fails check | SC "a failing leaf fails its umbrella and is named", "check runs lint, test and build:web in order" | ◐ |
| 42 | Later steps do not run after a failure | SC "check runs lint, test and build:web in order" | ◐ |
| 43 | No root package scripts | SC "root package.json declares no scripts" | ✅ |
| 44 | Generated and local files stay untracked | GI "generated and local files are ignored" | ✅ |
| 45 | Example env file is not ignored | GI "example env file is not ignored" | ✅ |
| 46 | AGENTS.md names the commands | AG "names the commands" | ✅ |
| 47 | AGENTS.md names layout and conventions | AG "names layout and conventions" | ✅ |
| 48 | Flaky test rule | AG "Flaky test rule" | ✅ |
| 49 | Test location rule | AG "Test location rule" | ✅ |
| 50 | Exception rule | AG "Exception rule" | ✅ |
| 51 | Lint attribute in production code fails lint | CK "a Rust lint attribute fails and names the file"; RR "lintAttributes > reads an outer allow", "lintAttributes > reads an inner allow", "lintAttributes > reads an expect", "lintAttributes > reads an allow through cfg_attr" | ✅ |
| 52 | Lint attribute in test code passes | RS "skips test code and reports binaries and build scripts" | ✅ |
| 53 | Text that mentions an attribute passes | RR "lintAttributes > reads text in a line comment", "lintAttributes > reads text in a string" | ✅ |
| 54 | Approved expect passes | CK "an approved expect passes, and fails once its item changes" | ✅ |
| 55 | Allow and inner attributes cannot be approved | RR "lintAttributes items and refusals > reports an allow", "lintAttributes items and refusals > reports an inner expect" | ✅ |
| 56 | Attribute on a module file cannot be approved | RR "lintAttributes refuses an attribute that covers a module file > #[expect(dead_code)] on a private module", "… > #[rustfmt::skip] on a private module", "… > #[expect(dead_code)] on an inline module that declares one" | ✅ |
| 57 | Skipped formatting in Rust fails | RR "lintAttributes items and refusals > reports rustfmt skip", "lintAttributes reports #[rustfmt::r#skip]", "lintAttributes reports #[cfg_attr(rustfmt, rustfmt_skip)]" | ✅ |
| 58 | Module declared for tests and for production | RS "a file of a test module declared again in its parent is production"; RR "productionModules reads production modules and their path values" | ✅ |
| 59 | Cast in a test list element | RR "lintAttributes reports an expect after a union used as a cast in a list" | ✅ |
| 60 | Lint error fails lint | LR "a file name does not relax the rules" (no exit status asserted) | ◐ |
| 61 | Unformatted file fails format check | FS "bun fmt covers components and leaves excluded files alone" | ✅ |
| 62 | Docs and license are not format-checked | FS "bun fmt covers components and leaves excluded files alone" | ✅ |
| 63 | Lint error in a component script fails lint | LR "a lint error in a component script is reported" | ✅ |
| 64 | Promise nobody awaits in a component script fails lint | LR "a call whose result is dropped in a component script is refused" | ✅ |
| 65 | Handled calls in a component script pass lint | LR "a handled call in a component script is accepted" | ✅ |
| 66 | Unformatted component fails format check | FS "bun fmt covers components and leaves excluded files alone" | ✅ |
| 67 | Format command writes components | FS "bun fmt covers components and leaves excluded files alone" (runs `bun fmt`, not `task fmt`) | ◐ |
| 68 | Vendored pack text is not format-checked | FS "bun fmt covers components and leaves excluded files alone" | ✅ |
| 69 | Stray configuration file is refused | FC "stray configuration files are refused"; CK "a stray formatter configuration fails and names the file" | ✅ (W1 names untested) |
| 70 | Lint section in bunfig.toml is refused | FC "a [lint] section is refused because it overrides .oxlintrc.json", "a prettier key in a manifest is refused" | ✅ |
| 71 | Unnamed exclusion is refused | CK "an ignore pattern fails without an entry and passes with one" | ✅ |
| 72 | Format command leaves excluded files alone | FS "bun fmt covers components and leaves excluded files alone" | ✅ |
| 73 | No oxc packages | VS "no oxc packages" | ✅ |
| 74 | Every configured rule runs | LR "every configured rule runs" | ✅ |
| 75 | Lint result does not depend on an earlier typecheck | no test (#439) | ✗ |
| 76 | A file name does not relax the rules | LR "a file name does not relax the rules" | ✅ |
| 77 | Test file in a production folder is refused | LR "test code in a production folder is refused with the folder it belongs in" | ✅ |
| 78 | Test runner import in a production folder is refused | LR "a bun:test import in a production folder is refused" | ✅ |
| 79 | Commit with a test in a production folder is stopped | HK "hooks run the local gate" (configuration only) | ◐ |
| 80 | Test code stays free in its own folder | LR "ordinary names and test folders are not reported" | ✅ |
| 81 | Scripts follow the production rules | LR "scripts follow the production rules" | ✅ |
| 82 | Leaves are callable on their own (`ci-pipeline`) | SC "lint:rust runs the production rules" | ◐ |
| 83 | Exception check is its own leaf (`ci-pipeline`) | SC "lint:exceptions runs the exception checker" | ✅ |

---

## 5. Design and Contract Coherence (warning only)

- [ ] Decisions in design.md match the code: D4 (C1) and D6 (W1, W2) differ
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

| Decision | Result | Files compared |
|---|---|---|
| D1 one command, one list of kinds | Matched | `check-exceptions.ts`, `exceptions/kinds.ts`, `Taskfile.yml` |
| D2 exact content, one entry per occurrence | Matched | `exceptions/registry.ts` |
| D3 directives found in text, line by line | Matched; U+2028 and U+2029 also start a line | `exceptions/directives.ts` |
| D4 content and refusals | **Mismatch** (C1): the Rust content follows the table, but not the promise that it holds all the tool reads | `rust-attributes.ts`, `exceptions/directives.ts`, `exceptions/whole-line.ts` |
| D5 strict level lists requirements | Matched as written; the design omits `jsconfig` (C2) | `lint-config.ts`, `typecheck-config.ts`, `tool-config.ts`, `strict-level.json` |
| D6 extra configuration files | **Mismatch** (W1, W2): not every second configuration is refused | `format-config.ts`, `tool-config.ts` |
| D7 what counts as production | Matched; `include!` of other files escapes it (W3) | `project.ts`, `exceptions/rust.ts` |
| D8 order of work | Matched, by commit history only (switch in `73bac97e`) | `git log main..HEAD` |

Signatures were compared literally with the source.

| Contract row | Result |
|---|---|
| `lint/exceptions.json` | Matched; blank text is also refused |
| `lint/strict-level.json` | Matched (`strict-level.ts:4-21`) |
| `Finding` | Matched |
| `Kind` | Matched |
| `Entry`, `parseEntries` | Matched |
| `compare` | Matched |
| `Project`, `openProject`, `parseConfig` | Matched |
| `directiveFindings` | Matched |
| `LintAttribute` | Matched (`readonly item`, `readonly refusal?`); behaviour in C1 |
| `productionModules` | Matched, including `{ value, nested }` |
| `rustFindings` | Matched; `testFileOf` exported (recorded), `moduleFolder` not |
| `StrictLevel`, `readStrictLevel` | Matched |
| `lintConfigFindings` | Matched |
| `formatConfigFindings`, `strayConfigFindings` | Matched |
| `typecheckFindings` | Matched |
| `typecheckProjectFindings` | Matched; also refuses unnamed files (recorded) |
| `toolConfigFindings` | Matched |
| `kinds` | Matched |
| `check-exceptions.ts` CLI | Matched; `--report` removed |
| `lint:exceptions` | Matched |
| `lint:ts`, `lint:rust` | Matched |
| `.oxlintrc.json` | Matched; `./e2e.config.ts` recorded |
| Messages | Matched; newlines print as `\n` |
| Deviation: 32 entries | Matched (`jq length` is 32) |
| Deviation: `productionModules` names | Matched |
| Deviation: `parseConfig`, `isRecord` exported | Matched |
| Deviation: `testFileOf` exported | Matched |
| Deviation: `whole-line.ts`, `isWholeLine`, `SEPARATOR` | Matched |
| Deviation: `SOURCE_EXTENSIONS` exported | Matched |
| Deviation: `./e2e.config.ts` | Matched |
| Deviation: unnamed `tsconfig` refused, filter sought in all web configurations | Matched |

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

**Commit range**: `239f432a..a2082b0e`

---

## Issues

Issues of iteration 4: C1, S1, S2 and S3 are resolved. W1 is tracked in #439.

The parent repeated C1, C2 and the `.OxlintRC.json` case of W1 with the real tools. The other cases rest on the verifier's run.

**CRITICAL**

- **C1. The content of an approved Rust `#[expect]` does not show where a line ends** (`scripts/lint/rust-attributes.ts`, `lintAttributes`). White space is collapsed, line breaks included, and a line break ends a `//` comment. `// then: println!("b");` can become `// then:` and a live `println!("b");` on the next line: same content, no new approval, and Clippy and `cargo fmt --check` pass on both. Clippy may still stop a given line for another reason, as it did for `std::process::exit(1);` before more code. No Rust entry exists today. Fix: keep the line breaks in `item`, trim each line, and test both sources.
- **C2. A nested `jsconfig.json` loosens type-aware lint unseen** (`scripts/lint/exceptions/typecheck-config.ts`, `isTsconfig`). `bun lint --type-aware` reads it like a `tsconfig.json`: with `{"compilerOptions":{"strict":true},"include":["*"]}` beside a file, the finding of `strict-boolean-expressions` on `if (a[0])` disappears. The checker looks only at `tsconfig*.json`. The repository has no such file. Fix: treat `jsconfig*.json` the same way, in any letter case.

**WARNING**

- **W1. Names of other configuration files are compared with regard to case.** On macOS `packages/a/.OxlintRC.json` turns a rule off unseen. By the verifier's run also `.Prettierrc`, `Rustfmt.toml` and `.Cargo/config.toml`. Fix: compare lower-case names.
- **W2. `bun fmt` reads a `prettier` key in a `package.yaml`**, which the checker does not. Fix: refuse the file.
- **W3. Rust code outside `.rs` files is not read**, when `include!("x.inc")` or `#[path = "x.inc"]` brings it in. An `expect` there goes unseen; Clippy still catches `allow` and `unwrap`. None exists. Fix here or in #431.
- **W4. `bun fmt` skips a `<script type="text/foo">` block in a component.** It is still linted. Fix or record the limit.
- **W5. One scenario has no test**: "Lint result does not depend on an earlier typecheck". Older than this change, tracked in #439.

**SUGGESTION**

- **S1.** Plain `bun lint` honours `--> oxlint-disable` in `.js`. The gate holds, because `--type-aware` refuses the line. Add `-->` to the openers.

---

## What the five iterations tried

| Iteration | Critical findings | Answer |
|---|---|---|
| 1 | A directive without a rule could be approved | Only tokens shaped like a rule name count |
| 2 | Rule names on a second comment line | A comment must open and close on one line; no tracking across lines |
| 3 | None; a statement over several lines (W1) | The covered line must hold the whole statement, chosen by the owner |
| 4 | Code beside a next-line comment | One accepted form: the comment stands alone |
| 5 | Line breaks in Rust content; `jsconfig.json` | Open |

The TypeScript and Svelte directives held in this iteration: of 11,088 generated `.js` and `.svelte` files, none silenced code outside its content. The open gaps are in two other parts, Rust content and the list of configuration file names. Each has a small fix.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [ ] PASS_WITH_WARNINGS: proceed
- [x] FAIL: the loop of five iterations is used up; wait for the owner

**Next step**: the owner decides between one more fix iteration beyond the limit and accepting C1 and C2 as recorded limits with an issue.
