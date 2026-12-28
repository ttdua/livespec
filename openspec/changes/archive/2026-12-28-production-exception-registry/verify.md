# Verification Report

**Change**: `production-exception-registry`
**Verified at**: `2026-12-27 19:27`
**Iteration**: `6`
**Verifier**: parent session, with independent evidence from `superspec.verifier`

**Outcome: PASS_WITH_WARNINGS.** The fresh tests pass, every acceptance criterion of #280 holds, and no critical issue remains. The six warnings are absent from the repository and tracked in issues, as the owner agreed for this iteration.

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

- [x] ADDED / MODIFIED: evidence for all 18 requirements. Not verified: the clause of "Lint and format checks" that lint does not depend on an earlier type check (W6)
- [x] REMOVED: not applicable, no requirement is removed
- [x] RENAMED: behaviour kept under the new name

Paths are under `scripts/lint/` unless shown otherwise.

| # | Requirement | Status | Implementation |
|---|---|---|---|
| 1 | Exception registry | Pass | `check-exceptions.ts:11-23`, `exceptions/registry.ts:107-141`, `exceptions/kinds.ts:12-38` |
| 2 | Registry entries | Pass | `exceptions/registry.ts:47-95,107-141` |
| 3 | Scope of the exception check | Pass (W3) | `exceptions/project.ts:82-120`, `exceptions/rust.ts:101-113` |
| 4 | Suppression directives need approval | Pass | `exceptions/directives.ts:8-28,159-195` |
| 5 | Directives that cannot be approved | Pass | `exceptions/directives.ts:42-71,146-156` |
| 6 | Approved directives cover a whole statement | Pass | `exceptions/directives.ts:122-156`, `exceptions/whole-line.ts:35-47` |
| 7 | Recorded strict level | Pass | `lint/strict-level.json`, `exceptions/strict-level.ts:4-32` |
| 8 | Loosened configuration needs approval | Pass | `exceptions/lint-config.ts:225-249`, `format-config.ts:33-61`, `typecheck-config.ts:91-105,133-144`, `tool-config.ts:24-72` |
| 9 | Looser lint settings | Pass | `exceptions/lint-config.ts:75-249` |
| 10 | Configuration outside the known files | Pass | `exceptions/tool-config.ts:9-19,74-80` |
| 11 | Files that the tools skip are refused | Pass | `exceptions/format-config.ts:77-120` |
| 12 | Code that the checks do not read is refused | Pass (W1 over-reports, W4 is outside its text) | `exceptions/component-script.ts:18-64`, `exceptions/rust.ts:123-151`, `rust-attributes.ts:288-315` |
| 13 | Configuration that cannot be approved | Pass (W2 over-reports) | `exceptions/typecheck-config.ts:107-131`, `tool-config.ts:82-93` |
| 14 | Single quality command (MODIFIED) | Pass (static) | `Taskfile.yml:19,75,188` |
| 15 | Contributor conventions (MODIFIED) | Pass | `AGENTS.md:5-69`, `.gitignore` |
| 16 | Lint attributes in Rust production code (RENAMED, MODIFIED) | Pass (W5) | `rust-attributes.ts:232-262`, `exceptions/rust.ts:101-175` |
| 17 | Lint and format checks (MODIFIED) | Pass; the order-independence clause is not verified (W6) | `.oxlintrc.json`, `bunfig.toml`, `livespec-plugin.ts:93-227`, `exceptions/format-config.ts:63-120` |
| 18 | Grouped task names (`ci-pipeline`, MODIFIED) | Pass | `Taskfile.yml:75,188` |

**Renamed requirement:** the old behaviour is kept under the new name, as modified. `allow` and `expect` are still reported (outer, inner, `cfg_attr`), and test code stays free. The report moved from `lint:rust` to `lint:exceptions`, still inside `task lint`. Only outer `expect` and `rustfmt::skip` can be approved.

---

## 4. Scenario Coverage

- [ ] Every scenario maps to a test: 86 scenarios, one without a test (W6, #439)
- [x] The project test command was run fresh in this step

**Test command**: `task check` on `a49b35b0`, clean tree
**Result**: exit 0. Unit tests: 13179 pass, 4 skip, 0 fail. Rust: 268 passed, 0 failed, 3 ignored. Go: ok, cached.

The checker alone, `bun scripts/lint/check-exceptions.ts`: exit 0, no output.

**Files.** In `tests/repo/exceptions/`, all `.test.ts`: CK `check`, RG `registry`, DR `directives`, WL `whole-line`, LC `lint-config`, TC `typecheck-config`, TL `tool-config`, FC `format-config`, RS `rust`, CS `component-script`. In `tests/repo/`: RR `rust-rules`, LR `lint-rules`, FS `format-scope`, SC `scripts`, GI `gitignore`, AG `agents-md`, VS `versions`, HK `hooks`.

**Marks:** ✅ covered, ◐ partial or structural, ✗ no test.

| # | Scenario | Test (file and full name) | |
|---|---|---|---|
| 1 | Disabling the old rule does not help | CK "the acceptance example fails" | ✅ |
| 2 | Approved exception passes | RG "compare: a finding with its entry is approved" | ✅ |
| 3 | Entry that matches nothing fails | CK "an entry that matches nothing fails" | ✅ |
| 4 | Changed code drops the approval | CK "an approved expect passes, and fails once its item changes"; RG "compare: changed content leaves both the finding and the entry unmatched" | ✅ |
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
| 24 | Loosened type check fails | TC "against a level: a false option", "against a level: each exclude pattern", "against a level: a missing folder", "skipLibCheck is reported when it is loose, with and without a level", "outDir is reported, with and without a level" | ✅ |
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
| 35 | Extra tool configuration fails | TL "a further configuration file is reported with its text: .golangci.yml", "… .clippy.toml", "… rustfmt.toml", "… .cargo/config.toml" | ✅ |
| 36 | Ignored tracked file is refused | FC "a tracked file that git ignores is refused" | ✅ |
| 37 | File name that lint skips is refused | FC "a production file whose name bun lint skips is refused" | ✅ |
| 38 | Script block that the formatter skips is refused | CS "refuses \"<script type=\\\"text/foo\\\">\"", "refuses \"<script lang=\\\"coffee\\\">\""; CK "a component script block that bun fmt skips fails and names the file" | ✅ |
| 39 | Rust code from another file is refused | RS "refuses code from another file: \"include!(\\\"x.inc\\\");\"", "refuses code from another file: \"#[path = \\\"x.inc\\\"]\nmod x;\"" | ✅ |
| 40 | Unnamed type check configuration is refused | TC "a nested packages/x/src/tsconfig.json the strict level does not name is refused", "an unnamed packages/a/src/JSConfig.json is read and refused" | ✅ |
| 41 | Svelte warning filter is refused | TL "a Svelte warning filter is refused: warningFilter" | ✅ |
| 42 | Clean clone passes check | command `bun install && task check` (parent) | ◐ |
| 43 | Any failing step fails check | SC "a failing leaf fails its umbrella and is named", "check runs lint, test and build:web in order" | ◐ |
| 44 | Later steps do not run after a failure | SC "check runs lint, test and build:web in order" | ◐ |
| 45 | No root package scripts | SC "root package.json declares no scripts" | ✅ |
| 46 | Generated and local files stay untracked | GI "generated and local files are ignored" | ✅ |
| 47 | Example env file is not ignored | GI "example env file is not ignored" | ✅ |
| 48 | AGENTS.md names the commands | AG "names the commands" | ✅ |
| 49 | AGENTS.md names layout and conventions | AG "names layout and conventions" | ✅ |
| 50 | Flaky test rule | AG "Flaky test rule" | ✅ |
| 51 | Test location rule | AG "Test location rule" | ✅ |
| 52 | Exception rule | AG "Exception rule" | ✅ |
| 53 | Lint attribute in production code fails lint | CK "a Rust lint attribute fails and names the file"; RR "lintAttributes > reads an outer allow", "lintAttributes > reads an inner allow", "lintAttributes > reads an expect", "lintAttributes > reads an allow through cfg_attr" | ✅ |
| 54 | Lint attribute in test code passes | RS "skips test code and reports binaries and build scripts" | ✅ |
| 55 | Text that mentions an attribute passes | RR "lintAttributes > reads text in a line comment", "lintAttributes > reads text in a string" | ✅ |
| 56 | Approved expect passes | CK "an approved expect passes, and fails once its item changes" | ✅ |
| 57 | Allow and inner attributes cannot be approved | RR "lintAttributes items and refusals > reports an allow", "lintAttributes items and refusals > reports an inner expect" | ✅ |
| 58 | Line break in a covered item drops the approval | CK "a line break that brings a commented call to life drops the approval" | ✅ |
| 59 | Attribute on a module file cannot be approved | RR "lintAttributes refuses an attribute that covers a module file > #[expect(dead_code)] on a private module", "… > #[rustfmt::skip] on a private module", "… > #[expect(dead_code)] on an inline module that declares one" | ✅ |
| 60 | Skipped formatting in Rust fails | RR "lintAttributes items and refusals > reports rustfmt skip", "lintAttributes reports #[rustfmt::r#skip]", "lintAttributes reports #[cfg_attr(rustfmt, rustfmt_skip)]" | ✅ |
| 61 | Module declared for tests and for production | RS "a file of a test module declared again in its parent is production" (uses a plain `mod x;`; my probe with `#[cfg(not(test))]` also reported the file) | ✅ |
| 62 | Cast in a test list element | RR "lintAttributes reports an expect after a union used as a cast in a list" | ✅ |
| 63 | Lint error fails lint | LR "a file name does not relax the rules" (no exit status asserted) | ◐ |
| 64 | Unformatted file fails format check | FS "bun fmt covers components and leaves excluded files alone" | ✅ |
| 65 | Docs and license are not format-checked | FS "bun fmt covers components and leaves excluded files alone" | ✅ |
| 66 | Lint error in a component script fails lint | LR "a lint error in a component script is reported" | ✅ |
| 67 | Promise nobody awaits in a component script fails lint | LR "a call whose result is dropped in a component script is refused" | ✅ |
| 68 | Handled calls in a component script pass lint | LR "a handled call in a component script is accepted" | ✅ |
| 69 | Unformatted component fails format check | FS "bun fmt covers components and leaves excluded files alone" | ✅ |
| 70 | Format command writes components | FS "bun fmt covers components and leaves excluded files alone" (runs `bun fmt`, not `task fmt`) | ◐ |
| 71 | Vendored pack text is not format-checked | FS "bun fmt covers components and leaves excluded files alone" | ✅ |
| 72 | Stray configuration file is refused | FC "stray configuration files are refused", "a configuration name in any letter case is refused: .Prettierrc"; CK "a stray formatter configuration fails and names the file" | ✅ |
| 73 | Lint section in bunfig.toml is refused | FC "a [lint] section is refused because it overrides .oxlintrc.json", "a prettier key in a manifest is refused" | ✅ |
| 74 | Unnamed exclusion is refused | CK "an ignore pattern fails without an entry and passes with one" | ✅ |
| 75 | Format command leaves excluded files alone | FS "bun fmt covers components and leaves excluded files alone" | ✅ |
| 76 | No oxc packages | VS "no oxc packages" | ✅ |
| 77 | Every configured rule runs | LR "every configured rule runs" | ✅ |
| 78 | Lint result does not depend on an earlier typecheck | no test (#439) | ✗ |
| 79 | A file name does not relax the rules | LR "a file name does not relax the rules" | ✅ |
| 80 | Test file in a production folder is refused | LR "test code in a production folder is refused with the folder it belongs in" | ✅ |
| 81 | Test runner import in a production folder is refused | LR "a bun:test import in a production folder is refused" | ✅ |
| 82 | Commit with a test in a production folder is stopped | HK "hooks run the local gate" (configuration only) | ◐ |
| 83 | Test code stays free in its own folder | LR "ordinary names and test folders are not reported" | ✅ |
| 84 | Scripts follow the production rules | LR "scripts follow the production rules" | ✅ |
| 85 | Leaves are callable on their own (`ci-pipeline`) | SC "lint:rust runs the production rules" | ◐ |
| 86 | Exception check is its own leaf (`ci-pipeline`) | SC "lint:exceptions runs the exception checker" | ✅ |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code, except D4 for three rare Rust function forms (W5)
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

| Decision | Result | Files compared |
|---|---|---|
| D1 one command, one list of kinds | Matched | `check-exceptions.ts`, `exceptions/kinds.ts`, `Taskfile.yml` |
| D2 exact content, one entry per occurrence | Matched | `exceptions/registry.ts` |
| D3 directives found in text | Matched, with additions D3 does not name (`-->`, U+2028 and U+2029) | `exceptions/directives.ts` |
| D4 content of a suppression and refusals | Mismatch for some function forms only (W5) | `rust-attributes.ts`, `exceptions/directives.ts`, `whole-line.ts` |
| D5 strict level lists requirements | Matched | `lint-config.ts`, `typecheck-config.ts`, `tool-config.ts`, `strict-level.json` |
| D6 extra configuration files | Matched in what it refuses; the script check refuses more than "a component `<script>`" (W1) | `format-config.ts`, `tool-config.ts`, `component-script.ts`, `rust.ts` |
| D7 what counts as production | Matched | `project.ts`, `exceptions/rust.ts`, `.oxlintrc.json` |
| D8 order of work | Matched, by commit history only (switch in `73bac97e`) | `git show --stat 73bac97e` |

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
| `LintAttribute` | Signature matched; `item` is as written (recorded deviation) |
| `productionModules` | Matched, including `{ value, nested }` |
| `rustFindings` | Matched; `testFileOf` exported (recorded), `moduleFolder` not |
| `StrictLevel`, `readStrictLevel` | Matched |
| `lintConfigFindings` | Matched |
| `formatConfigFindings`, `strayConfigFindings` | Matched |
| `typecheckFindings` | Matched |
| `typecheckProjectFindings` | Signature matched; also reads `jsconfig*.json` and refuses unnamed files |
| `toolConfigFindings` | Matched |
| `kinds` | Matched |
| `check-exceptions.ts` CLI | Matched |
| `lint:exceptions` | Matched |
| `lint:ts`, `lint:rust` | Matched |
| `.oxlintrc.json` | Matched; `./e2e.config.ts` recorded |
| Messages | Matched; newlines print as `\n` |
| Deviation: 32 entries | Matched (length is 32) |
| Deviation: `productionModules` names | Matched |
| Deviation: `parseConfig`, `isRecord` exported | Matched |
| Deviation: `testFileOf` exported | Matched |
| Deviation: `whole-line.ts`, `isWholeLine`, `SEPARATOR` | Matched |
| Deviation: `SOURCE_EXTENSIONS`, `nameOf`, `lineOf` exported | Matched |
| Deviation: `component-script.ts`, `componentScriptFindings` | Matched |
| Deviation: `sourceReferences`, `item` as written | Matched |
| Deviation: `./e2e.config.ts` | Matched |
| Deviation: unnamed `tsconfig` refused, filter sought in all web configurations | Matched |

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

**Commit range**: `239f432a..a49b35b0`

---

## Issues

Issues of iteration 5: C1, C2, W1 to W4 and S1 are resolved. W5 is tracked in #439.

The parent repeated W1 to W5 with the real checker, except the formatter's handling of JSON-LD in W1.

**CRITICAL**

None.

**WARNING**

| # | Finding | Tracked in |
|---|---|---|
| W1 | The component script check also refuses text that mentions `<script type=…>` in a comment, and data scripts such as JSON-LD in `<svelte:head>` (`exceptions/component-script.ts`) | #451 |
| W2 | Any `onwarn` in a web configuration is refused, the Rollup hook included (`exceptions/tool-config.ts`) | #451 |
| W3 | `.vue` and `.astro` files are linted, but the checker does not read them (`exceptions/project.ts`) | #451 |
| W4 | A Cargo target `path` to a file without `.rs` brings in code that the checker does not read (`exceptions/rust.ts`) | #431 |
| W5 | `async unsafe fn`, `const unsafe fn` and `const extern "C" fn` are covered past their end, which asks for approval too often (`rust-attributes.ts`) | #431 |
| W6 | "Lint result does not depend on an earlier typecheck" has no test; older than this change | #439 |

W1, W2 and W5 refuse or cover too much. W3 and W4 miss something, in files that do not exist here.

**SUGGESTION**

- **S1.** Wording: the `-->` opener and the fixture configurations in the spec. Part of #451.
- **S2.** `AGENTS.md` could say that a new Clippy setting joins the strict level too, as it says for lint rules.
- **S3.** The kind of an unread script block or `include!` is `suppression`, which may surprise a reader of the message.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting: six warnings, all tracked in #431, #439 and #451
- [ ] FAIL: fix the cause, then re-apply

**Next step**: run `/opsx-continue` in this worktree to create the finalize artifact, then `/opsx-archive`.
