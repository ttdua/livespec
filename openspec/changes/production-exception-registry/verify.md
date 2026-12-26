# Verification Report

**Change**: `production-exception-registry`
**Verified at**: `2026-12-27 00:44`
**Iteration**: `4`
**Verifier**: parent session, with independent evidence from `superspec.verifier`

**Outcome: FAIL.** The fresh tests pass, but one form of an approved directive can still be widened (C1). The verifier graded it a warning, because the form is unusual. The parent grades it critical: it breaks a MUST of this change, nothing records it, and iteration 2 graded the same kind of defect that way.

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

- [ ] ADDED / MODIFIED: "Approved directives cover a whole statement" fails (C1); the other 15 pass
- [x] REMOVED: not applicable, no requirement is removed
- [x] RENAMED: behaviour kept under the new name

Paths are under `scripts/lint/` unless shown otherwise.

| # | Requirement | Status | Implementation |
|---|---|---|---|
| 1 | Exception registry | Pass | `check-exceptions.ts:11-23`, `exceptions/registry.ts:103-137`, `exceptions/kinds.ts:11-37` |
| 2 | Registry entries | Pass | `exceptions/registry.ts:26-91, 103-137` |
| 3 | Scope of the exception check | Pass (S2) | `exceptions/project.ts:81-119`, `exceptions/rust.ts:96-127` |
| 4 | Suppression directives need approval | Pass | `exceptions/directives.ts:8-28, 146-182` |
| 5 | Directives that cannot be approved | Pass | `exceptions/directives.ts:29-69, 137-144` |
| 6 | Approved directives cover a whole statement | **Fail** (C1) | `exceptions/directives.ts:125-134`, `exceptions/whole-line.ts:35-47` |
| 7 | Recorded strict level | Pass | `lint/strict-level.json`, `exceptions/strict-level.ts:4-32` |
| 8 | Loosened configuration needs approval | Pass | `exceptions/lint-config.ts:225-249`, `format-config.ts:31-59`, `typecheck-config.ts:91-147`, `tool-config.ts:25-73` |
| 9 | Looser lint settings | Pass | `exceptions/lint-config.ts:36-249` |
| 10 | Configuration outside the known files | Pass | `exceptions/tool-config.ts:10-20, 75-81` |
| 11 | Configuration that cannot be approved | Pass (S1) | `exceptions/format-config.ts:61-99`, `typecheck-config.ts:113-129`, `tool-config.ts:83-94` |
| 12 | Single quality command (MODIFIED) | Pass (static) | `Taskfile.yml:19, 75, 188` |
| 13 | Contributor conventions (MODIFIED) | Pass | `AGENTS.md:9-12, 28-46, 54-55, 67-70`, `.gitignore` |
| 14 | Lint attributes in Rust production code (RENAMED, MODIFIED) | Pass (#431) | `rust-attributes.ts:215-268, 295-333`, `exceptions/rust.ts:96-127` |
| 15 | Lint and format checks (MODIFIED) | Pass (S4) | `.oxlintrc.json`, `bunfig.toml`, `livespec-plugin.ts`, `exceptions/format-config.ts:31-99` |
| 16 | Grouped task names (`ci-pipeline`, MODIFIED) | Pass | `Taskfile.yml:75, 161, 173, 188` |

**Renamed requirement:** the old behaviour is kept as modified.
- `allow` and `expect` are still reported, outer, inner and through `cfg_attr`.
- Test code stays free, and unclear `#[cfg(test)]` modules still count as production.
- The report moved from `lint:rust` to `lint:exceptions`; both run inside `task lint`.
- Outer `expect` and `rustfmt::skip` can now be approved.

---

## 4. Scenario Coverage

- [ ] Every scenario maps to a test: 82 scenarios, one without a test (W1, #439)
- [x] The project test command was run fresh in this step

**Test command**: `task check` on `02cf911b`, clean tree
**Result**: exit 0. Unit tests: 13030 pass, 4 skip, 0 fail. Rust: 268 passed, 0 failed, 3 ignored. Go: ok, cached.

The checker alone, `bun scripts/lint/check-exceptions.ts`: exit 0, no output.

Files in `tests/repo/exceptions/`: CK `check`, RG `registry`, DR `directives`, WL `whole-line`, LC `lint-config`, TC `typecheck-config`, TL `tool-config`, FC `format-config`, RS `rust`.

Files in `tests/repo/`: RR `rust-rules`, LR `lint-rules`, FS `format-scope`, SC `scripts`, GI `gitignore`, AG `agents-md`, VS `versions`, HK `hooks`. All end in `.test.ts`.

Marks: ✅ covered, ◐ partial or structural, ✗ no test. FS, GI, VS and HK were read but are not part of the test command above.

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
| 19 | Statement over several lines cannot be approved | WL "a line that may go on cannot be approved: export const x = raw as {"; RG "compare: a refused finding is reported even with its entry" | ✅ (C1 form untested) |
| 20 | New rule must join the strict level | LC "the strict level holds every configured rule" | ✅ |
| 21 | New exclusion fails | CK "an ignore pattern fails without an entry and passes with one", "a [fmt] exclusion fails and names the file" | ✅ |
| 22 | New test pattern fails | CK "a test pattern fails without an entry and passes with one" | ✅ |
| 23 | Loosened type check fails | TC "against a level: a false option" (and the other "against a level: …" cases), "strict is reported when it is loose, with and without a level", "outDir is reported, with and without a level" | ✅ |
| 24 | Loosened Clippy settings fail | TL "clippy.toml: a loosened value", "Cargo.toml: \"[lints.rust]\\ndead_code = \\\"allow\\\"\\n\"" | ✅ |
| 25 | Tightening needs no approval | LC "a rule outside the level set to \"error\" without options is accepted"; CK "an ignore pattern removed with its entry passes" | ◐ |
| 26 | Rule turned off fails | LC "the rule set to \"off\" is off", "the rule set to \"warn\" is warn", "a rule removed from the configuration is missing", "a rule with other options is reported with its value" | ✅ |
| 27 | Rule turned off under another spelling fails | LC "a second spelling of a rule set to off is reported" | ✅ |
| 28 | Rule enabled by a category turned off fails | LC "a rule enabled only by a category is reported when it is turned off" | ✅ |
| 29 | Rule relaxed for production files fails | LC "an override for a pattern outside testFiles that turns a rule off is reported" | ✅ |
| 30 | Plugin or category lowered fails | LC "a missing plugin is reported", "a category lowered below the level is reported" | ✅ |
| 31 | Unknown lint key fails | LC "a top-level key the checker does not know is reported" | ✅ |
| 32 | Rule relaxed for test code passes | LC "an override for a pattern in testFiles that turns rules off is accepted" | ✅ |
| 33 | New rule with options must join the strict level | LC "a rule outside the level with options is reported with its value" | ✅ |
| 34 | Extra tool configuration fails | TL "a further configuration file is reported with its text: .golangci.yml" (and the other files of that table) | ✅ |
| 35 | Ignored tracked file is refused | FC "a tracked file that git ignores is refused" | ✅ |
| 36 | File name that lint skips is refused | FC "a production file whose name bun lint skips is refused" | ✅ |
| 37 | Unnamed type check configuration is refused | TC "a nested tsconfig the strict level does not name is refused" | ✅ |
| 38 | Svelte warning filter is refused | TL "a Svelte warning filter is refused: warningFilter" | ✅ |
| 39 | Clean clone passes check | command `bun install && task check` (parent) | ◐ |
| 40 | Any failing step fails check | SC "a failing leaf fails its umbrella and is named", "check runs lint, test and build:web in order" | ◐ |
| 41 | Later steps do not run after a failure | SC "check runs lint, test and build:web in order" | ◐ |
| 42 | No root package scripts | SC "root package.json declares no scripts" | ✅ |
| 43 | Generated and local files stay untracked | GI "generated and local files are ignored" | ✅ |
| 44 | Example env file is not ignored | GI "example env file is not ignored" | ✅ |
| 45 | AGENTS.md names the commands | AG "names the commands" | ✅ |
| 46 | AGENTS.md names layout and conventions | AG "names layout and conventions" | ✅ |
| 47 | Flaky test rule | AG "Flaky test rule" | ✅ |
| 48 | Test location rule | AG "Test location rule" | ✅ |
| 49 | Exception rule | AG "Exception rule" | ✅ |
| 50 | Lint attribute in production code fails lint | CK "a Rust lint attribute fails and names the file"; RR "lintAttributes > reads an outer allow", "lintAttributes > reads an inner allow", "lintAttributes > reads an expect", "lintAttributes > reads an allow through cfg_attr" | ✅ |
| 51 | Lint attribute in test code passes | RS "skips test code and reports binaries and build scripts" | ✅ |
| 52 | Text that mentions an attribute passes | RR "lintAttributes > reads text in a line comment", "lintAttributes > reads text in a string" | ✅ |
| 53 | Approved expect passes | CK "an approved expect passes, and fails once its item changes" | ✅ |
| 54 | Allow and inner attributes cannot be approved | RR "lintAttributes items and refusals > reports an allow", "lintAttributes items and refusals > reports an inner expect" | ✅ |
| 55 | Attribute on a module file cannot be approved | RR "lintAttributes refuses an attribute that covers a module file > #[expect(dead_code)] on a private module", "… > #[rustfmt::skip] on a private module", "… > #[expect(dead_code)] on an inline module that declares one" | ✅ |
| 56 | Skipped formatting in Rust fails | RR "lintAttributes items and refusals > reports rustfmt skip", "lintAttributes reports #[rustfmt::r#skip]", "lintAttributes reports #[cfg_attr(rustfmt, rustfmt_skip)]" | ✅ |
| 57 | Module declared for tests and for production | RS "a file of a test module declared again in its parent is production"; RR "productionModules reads production modules and their path values" | ✅ |
| 58 | Cast in a test list element | RR "lintAttributes reports an expect after a union used as a cast in a list" | ✅ |
| 59 | Lint error fails lint | LR "a file name does not relax the rules" (no exit status asserted) | ◐ |
| 60 | Unformatted file fails format check | FS "bun fmt covers components and leaves excluded files alone" | ✅ |
| 61 | Docs and license are not format-checked | FS "bun fmt covers components and leaves excluded files alone" | ✅ |
| 62 | Lint error in a component script fails lint | LR "a lint error in a component script is reported" | ✅ |
| 63 | Promise nobody awaits in a component script fails lint | LR "a call whose result is dropped in a component script is refused" | ✅ |
| 64 | Handled calls in a component script pass lint | LR "a handled call in a component script is accepted" | ✅ |
| 65 | Unformatted component fails format check | FS "bun fmt covers components and leaves excluded files alone" | ✅ |
| 66 | Format command writes components | FS "bun fmt covers components and leaves excluded files alone" (runs `bun fmt`, not `task fmt`) | ◐ |
| 67 | Vendored pack text is not format-checked | FS "bun fmt covers components and leaves excluded files alone" | ✅ |
| 68 | Stray configuration file is refused | FC "stray configuration files are refused"; CK "a stray formatter configuration fails and names the file" | ✅ |
| 69 | Lint section in bunfig.toml is refused | FC "a [lint] section is refused because it overrides .oxlintrc.json", "a prettier key in a manifest is refused" | ✅ |
| 70 | Unnamed exclusion is refused | CK "an ignore pattern fails without an entry and passes with one" | ✅ |
| 71 | Format command leaves excluded files alone | FS "bun fmt covers components and leaves excluded files alone" | ✅ |
| 72 | No oxc packages | VS "no oxc packages" | ✅ |
| 73 | Every configured rule runs | LR "every configured rule runs" | ✅ |
| 74 | Lint result does not depend on an earlier typecheck | no test (#439) | ✗ |
| 75 | A file name does not relax the rules | LR "a file name does not relax the rules" | ✅ |
| 76 | Test file in a production folder is refused | LR "test code in a production folder is refused with the folder it belongs in" | ✅ |
| 77 | Test runner import in a production folder is refused | LR "a bun:test import in a production folder is refused" | ✅ |
| 78 | Commit with a test in a production folder is stopped | HK "hooks run the local gate" (configuration only) | ◐ |
| 79 | Test code stays free in its own folder | LR "ordinary names and test folders are not reported" | ✅ |
| 80 | Scripts follow the production rules | LR "scripts follow the production rules" | ✅ |
| 81 | Leaves are callable on their own (`ci-pipeline`) | SC "lint:rust runs the production rules" | ◐ |
| 82 | Exception check is its own leaf (`ci-pipeline`) | SC "lint:exceptions runs the exception checker" | ✅ |

---

## 5. Design and Contract Coherence (warning only)

- [ ] Decisions in design.md match the code: D4 differs (C1)
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

| Decision | Result | Files compared |
|---|---|---|
| D1 one command, one list of kinds | Matched | `check-exceptions.ts`, `exceptions/kinds.ts`, `Taskfile.yml` |
| D2 exact content, one entry per occurrence | Matched | `exceptions/registry.ts` |
| D3 directives found in text, line by line | Matched; U+2028 and U+2029 also start a line | `exceptions/directives.ts` |
| D4 content and refusals | **Mismatch** (C1): the code on a next-line directive's own row is not judged for wholeness | `exceptions/directives.ts`, `exceptions/whole-line.ts`, `rust-attributes.ts` |
| D5 strict level lists requirements | Matched | `lint-config.ts`, `typecheck-config.ts`, `tool-config.ts`, `strict-level.json` |
| D6 extra configuration files | Matched | `format-config.ts`, `tool-config.ts` |
| D7 what counts as production | Matched (S2 on letter case) | `project.ts`, `exceptions/rust.ts` |
| D8 order of work | Matched by commit order only: modules first, switch in `73bac97e` | `git log main..HEAD` |

| Contract row | Result |
|---|---|
| `lint/exceptions.json` | Matched; blank text is also refused |
| `lint/strict-level.json` | Matched (`strict-level.ts:4-21`) |
| `Finding` | Matched literally |
| `Kind` | Matched literally |
| `Entry`, `parseEntries` | Matched literally |
| `compare` | Matched literally |
| `Project`, `openProject`, `parseConfig` | Matched literally |
| `directiveFindings` | Signature matched; behaviour in C1 |
| `LintAttribute` | Matched (`readonly item`, `readonly refusal?`) |
| `productionModules` | Matched literally, including `{ value, nested }` |
| `rustFindings` | Matched; `testFileOf` still exported (recorded), `moduleFolder` not |
| `StrictLevel`, `readStrictLevel` | Matched |
| `lintConfigFindings` | Matched |
| `formatConfigFindings`, `strayConfigFindings` | Matched |
| `typecheckFindings` | Matched |
| `typecheckProjectFindings` | Matched; also refuses unnamed files (recorded) |
| `toolConfigFindings` | Matched |
| `kinds` | Matched |
| `check-exceptions.ts` CLI | Matched |
| `lint:exceptions` | Matched |
| `lint:ts`, `lint:rust` | Matched |
| `.oxlintrc.json` | Matched; `./e2e.config.ts` recorded |
| Messages | Matched; newlines print as `\n` |
| Deviation: 32 entries | Matched |
| Deviation: `productionModules` names | Matched |
| Deviation: `parseConfig`, `isRecord` exported | Matched |
| Deviation: `testFileOf` exported | Matched |
| Deviation: `./e2e.config.ts` | Matched |
| Deviation: unnamed `tsconfig` refused, filter sought in all web configurations | Matched |
| Not listed: `whole-line.ts` exports | Missing from both (S3) |

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

**Commit range**: `239f432a..02cf911b`

---

## Issues

Issues of iteration 3: W2, W3 and S1 are resolved. W1 is resolved for the reported form; C1 is a related form. W4 is tracked in #439, S3 in #431. S2 is recorded in `apply.md`, S4 was kept by decision.

**CRITICAL**

- **C1. A next-line directive with code after its comment, on the same row, can be widened** (`scripts/lint/exceptions/directives.ts`, `holdsWholeStatement`). For `/* oxlint-disable-next-line x */ const b = raw as {`, `bun lint` also silences the directive's own row. The checker judges only the next row, `k: string;`, and calls it whole. After approval, members added to the type change neither the content nor any check. `eslint-disable-next-line` behaves the same, and `bun fmt` keeps the form. The parent repeated all of this with the real tools.
  - Not affected: `@ts-ignore` in this position, and directives that stand after the code; both tools still report the row.
  - No such line exists in the repository.
  - Fix: refuse a next-line directive with code after its comment on the same row, state it in D4 and the spec, and test both tools.

**WARNING**

- **W1. One scenario has no test**: "Lint result does not depend on an earlier typecheck". Older than this change, tracked in #439.

**SUGGESTION**

- **S1.** `TSConfig.json` in another letter case is read by type-aware lint on macOS, but not by the checker. In the verifier's probe it hid no error. Compare the name in lower case.
- **S2.** `bun lint` skips a file with an extension in capitals, such as `a.TS`, and the checker does not count it as production. Refuse such names, like `.min.`.
- **S3.** `whole-line.ts` with its two exports is in neither the Contracts nor the deviations. Add a line to `apply.md`.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [ ] PASS_WITH_WARNINGS: proceed
- [x] FAIL: fix the cause, then re-apply (iteration 5)

**Next step**: run `/opsx-apply`, which starts fix iteration 5, the last one, then `/opsx-verify`. If that verify fails too, the loop stops and the owner decides.
