# Verification Report

**Change**: `production-exception-registry`
**Verified at**: `2026-12-26 23:41`
**Iteration**: `3`
**Verifier**: parent session, with independent evidence from `superspec.verifier`

**Outcome: PASS_WITH_WARNINGS.** The verifier recommended FAIL. The parent grades its critical finding as a warning, because the behaviour is what the owner approved; W1 gives both readings and the owner decides.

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

- [x] ADDED / MODIFIED: implementation evidence for all 15 requirements, with W1 to W3
- [x] REMOVED: not applicable, no requirement is removed
- [x] RENAMED: behaviour kept under the new name

Paths are under `scripts/lint/` unless shown otherwise.

| # | Requirement | Status | Implementation |
|---|---|---|---|
| 1 | Exception registry | Pass | `check-exceptions.ts:11-23`, `exceptions/registry.ts:103-137`, `exceptions/kinds.ts:11-37` |
| 2 | Registry entries | Pass | `exceptions/registry.ts:43-91, 103-137` |
| 3 | Scope of the exception check | Pass | `exceptions/project.ts:81-118`, `exceptions/rust.ts:96-127` |
| 4 | Suppression directives need approval | Pass; the verifier says Fail, see W1 | `exceptions/directives.ts:7-27, 70-118` |
| 5 | Directives that cannot be approved | Pass | `exceptions/directives.ts:28-68, 103-105` |
| 6 | Recorded strict level | Pass | `lint/strict-level.json`, `exceptions/strict-level.ts:4-32` |
| 7 | Loosened configuration needs approval | Pass (S1) | `exceptions/lint-config.ts:219`, `format-config.ts:30`, `typecheck-config.ts:90-146`, `tool-config.ts:25-73` |
| 8 | Looser lint settings | Pass (W3) | `exceptions/lint-config.ts:36-243` |
| 9 | Configuration outside the known files | Pass | `exceptions/tool-config.ts:10-20, 75-81` |
| 10 | Configuration that cannot be approved | Pass | `exceptions/format-config.ts:78-91`, `typecheck-config.ts:112-128`, `tool-config.ts:83-100` |
| 11 | Single quality command (MODIFIED) | Pass (static) | `Taskfile.yml:19, 75-78, 188` |
| 12 | Contributor conventions (MODIFIED) | Pass | `AGENTS.md:9-12, 54-55, 67`, `.gitignore` |
| 13 | Lint attributes in Rust production code (RENAMED, MODIFIED) | Pass (S3, S4; #431) | `rust-attributes.ts:215-256, 295-333`, `exceptions/rust.ts:96-127` |
| 14 | Lint and format checks (MODIFIED) | Pass; the verifier says Fail, see W2 | `.oxlintrc.json`, `bunfig.toml`, `exceptions/format-config.ts:30-91` |
| 15 | Grouped task names (`ci-pipeline`, MODIFIED) | Pass | `Taskfile.yml:75-78, 188` |

**Renamed requirement:** the old behaviour is kept as modified.
- `allow` and `expect`, outer, inner or through `cfg_attr`, are still reported.
- Test code stays free, and unclear `#[cfg(test)]` modules still count as production.
- The report moved from `lint:rust` to `lint:exceptions`, both inside `task lint`.
- Outer `expect` and `rustfmt::skip` can now be approved.

---

## 4. Scenario Coverage

- [ ] Every scenario maps to a test: 80 scenarios, one without a test (W4, #439)
- [x] The project test command was run fresh in this step

**Test command**: `task check` on `4e179423`, clean tree
**Result**: exit 0. Unit tests: 12967 pass, 4 skip, 0 fail. Rust: 268 passed, 0 failed, 3 ignored. Go: ok, cached.

The checker alone, `bun scripts/lint/check-exceptions.ts`: exit 0, no output.

**Files:** in `tests/repo/exceptions/`: CK `check`, RG `registry`, DR `directives`, LC `lint-config`, TC `typecheck-config`, TL `tool-config`, FC `format-config`, RS `rust`. In `tests/repo/`: RR `rust-rules`, LR `lint-rules`, FS `format-scope`, SC `scripts`, GI `gitignore`, AG `agents-md`, VS `versions`, HK `hooks`. All end in `.test.ts`.

✅ covered, ◐ partial or structural, ✗ no test.

| # | Scenario | Test (first file is the one counted) | |
|---|---|---|---|
| 1 | Disabling the old rule does not help | CK "the acceptance example fails" | ✅ |
| 2 | Approved exception passes | RG "compare: a finding with its entry is approved" | ✅ |
| 3 | Entry that matches nothing fails | CK "an entry that matches nothing fails" | ✅ |
| 4 | Changed code drops the approval | RG "compare: changed content leaves both the finding and the entry unmatched" | ◐ (W1) |
| 5 | An edit elsewhere keeps the approval | RG "compare: the line number does not affect approval" | ✅ |
| 6 | A copy needs its own entry | RG "compare: two findings need two entries" | ✅ |
| 7 | Malformed entry fails | RG "parseEntries reports a missing reason", "parseEntries reports a blank approvedBy", "parseEntries reports an unknown field", "parseEntries reports a kind that is not registered"; CK "a malformed entry fails" | ✅ |
| 8 | Test code suppresses checks freely | CK "the same example in a test file passes" | ✅ |
| 9 | Script is production code | CK "a script is checked" | ✅ |
| 10 | Suppression without an entry fails | CK "content over several lines is reported on one line, escaped as in the registry" | ✅ |
| 11 | Type check directive in any comment form | DR "@ts-ignore after a line comment", "@ts-expect-error after a triple slash", "@ts-ignore inside a one-line block comment", "@ts-expect-error inside a JSDoc comment", "@ts-ignore on line 3 of a block comment" | ✅ |
| 12 | Suppression in component markup | DR "svelte-ignore in markup has no fixed end", "prettier-ignore in svelte markup has no fixed end" | ✅ |
| 13 | Formatter directive | DR "prettier-ignore in ts has no fixed end", "prettier-ignore in css has no fixed end" | ✅ |
| 14 | Every formatted file type is read | DR "prettier-ignore in %s is reported" (`a.htm`, `a.scss`, `a.less`) | ✅ (S2) |
| 15 | Text about a directive passes | DR "a documented directive name is not a directive" | ✅ |
| 16 | Whole-file directive cannot be approved | DR "whole-file oxlint-disable covers the rest of the file", "@ts-nocheck covers the rest of the file"; RG "compare: a refused finding is reported even with its entry" | ✅ |
| 17 | Directive without a rule cannot be approved | DR "next-line directive without a rule name", "oxlint-disable-next-line with \"--why\" names no rule", "go nolint naming all" | ✅ |
| 18 | Directive over several lines cannot be approved | DR "oxlint-disable-line in a.ts is refused when its comment closes on a later row", "oxlint-disable-line in a.ts is refused when its comment opens on an earlier row", "a next-line comment over several rows is refused" | ✅ |
| 19 | New rule must join the strict level | LC "the strict level holds every configured rule" | ✅ |
| 20 | New exclusion fails | CK "an ignore pattern fails without an entry and passes with one", "a [fmt] exclusion fails and names the file" | ✅ |
| 21 | New test pattern fails | CK "a test pattern fails without an entry and passes with one" | ✅ |
| 22 | Loosened type check fails | TC "against a level: %s", "%s is reported when it is loose, with and without a level", "%s is reported, with and without a level" | ✅ |
| 23 | Loosened Clippy settings fail | TL "clippy.toml: %s", "Cargo.toml: %j" | ✅ |
| 24 | Tightening needs no approval | LC "a rule outside the level set to %p without options is accepted"; CK "an ignore pattern removed with its entry passes" | ◐ |
| 25 | Rule turned off fails | LC "the rule set to %p is off", "the rule set to %p is warn", "a rule removed from the configuration is missing", "a rule with other options is reported with its value" | ✅ |
| 26 | Rule turned off under another spelling fails | LC "a second spelling of a rule set to off is reported" | ✅ |
| 27 | Rule enabled by a category turned off fails | LC "a rule enabled only by a category is reported when it is turned off" | ✅ |
| 28 | Rule relaxed for production files fails | LC "an override for a pattern outside testFiles that turns a rule off is reported" | ✅ |
| 29 | Plugin or category lowered fails | LC "a missing plugin is reported", "a category lowered below the level is reported" | ✅ |
| 30 | Unknown lint key fails | LC "a top-level key the checker does not know is reported" | ✅ |
| 31 | Rule relaxed for test code passes | LC "an override for a pattern in testFiles that turns rules off is accepted" | ✅ |
| 32 | New rule with options must join the strict level | LC "a rule outside the level with options is reported with its value" | ✅ |
| 33 | Extra tool configuration fails | TL "a further configuration file is reported with its text: %s" | ✅ |
| 34 | Ignored tracked file is refused | FC "a tracked file that git ignores is refused" | ✅ |
| 35 | Unnamed type check configuration is refused | TC "a nested tsconfig the strict level does not name is refused" | ✅ |
| 36 | Svelte warning filter is refused | TL "a Svelte warning filter is refused: %s" | ✅ |
| 37 | Clean clone passes check | command `bun install && task check` (not run here) | ◐ |
| 38 | Any failing step fails check | SC "a failing leaf fails its umbrella and is named", "check runs lint, test and build:web in order" | ◐ |
| 39 | Later steps do not run after a failure | SC "check runs lint, test and build:web in order" | ◐ |
| 40 | No root package scripts | SC "root package.json declares no scripts" | ✅ |
| 41 | Generated and local files stay untracked | GI "generated and local files are ignored" | ✅ |
| 42 | Example env file is not ignored | GI "example env file is not ignored" | ✅ |
| 43 | AGENTS.md names the commands | AG "names the commands" | ✅ |
| 44 | AGENTS.md names layout and conventions | AG "names layout and conventions" | ✅ |
| 45 | Flaky test rule | AG "Flaky test rule" | ✅ |
| 46 | Test location rule | AG "Test location rule" | ✅ |
| 47 | Exception rule | AG "Exception rule" | ✅ |
| 48 | Lint attribute in production code fails lint | CK "a Rust lint attribute fails and names the file"; RR "reads an outer allow", "reads an inner allow", "reads an expect", "reads an allow through cfg_attr" | ✅ |
| 49 | Lint attribute in test code passes | RS "skips test code and reports binaries and build scripts" | ✅ |
| 50 | Text that mentions an attribute passes | RR "reads text in a line comment", "reads text in a string" | ✅ |
| 51 | Approved expect passes | CK "an approved expect passes, and fails once its item changes" | ✅ |
| 52 | Allow and inner attributes cannot be approved | RR "reports an allow", "reports an inner expect" | ✅ |
| 53 | Attribute on a module file cannot be approved | RR "#[expect(dead_code)] on a private module", "#[rustfmt::skip] on a private module", "#[expect(dead_code)] on an inline module that declares one" | ✅ |
| 54 | Skipped formatting in Rust fails | RR "reports rustfmt skip", "lintAttributes reports %s" | ✅ |
| 55 | Module declared for tests and for production | RS "a file of a test module declared again in its parent is production"; RR "productionModules reads production modules and their path values" | ✅ |
| 56 | Cast in a test list element | RR "lintAttributes reports an expect after a union used as a cast in a list" | ✅ |
| 57 | Lint error fails lint | LR "a file name does not relax the rules" (no exit status asserted) | ◐ (W2) |
| 58 | Unformatted file fails format check | FS "bun fmt covers components and leaves excluded files alone" | ✅ |
| 59 | Docs and license are not format-checked | FS "bun fmt covers components and leaves excluded files alone" | ✅ |
| 60 | Lint error in a component script fails lint | LR "a lint error in a component script is reported" | ✅ |
| 61 | Promise nobody awaits in a component script fails lint | LR "a call whose result is dropped in a component script is refused" | ✅ |
| 62 | Handled calls in a component script pass lint | LR "a handled call in a component script is accepted" | ✅ |
| 63 | Unformatted component fails format check | FS "bun fmt covers components and leaves excluded files alone" | ✅ |
| 64 | Format command writes components | FS "bun fmt covers components and leaves excluded files alone" (runs `bun fmt`, not `task fmt`) | ◐ |
| 65 | Vendored pack text is not format-checked | FS "bun fmt covers components and leaves excluded files alone" | ✅ |
| 66 | Stray configuration file is refused | FC "stray configuration files are refused"; CK "a stray formatter configuration fails and names the file" | ✅ |
| 67 | Lint section in bunfig.toml is refused | FC "a [lint] section is refused because it overrides .oxlintrc.json", "a prettier key in a manifest is refused" | ✅ |
| 68 | Unnamed exclusion is refused | CK "an ignore pattern fails without an entry and passes with one" | ✅ |
| 69 | Format command leaves excluded files alone | FS "bun fmt covers components and leaves excluded files alone" | ✅ |
| 70 | No oxc packages | VS "no oxc packages" | ✅ |
| 71 | Every configured rule runs | LR "every configured rule runs" | ✅ |
| 72 | Lint result does not depend on an earlier typecheck | no test (#439) | ✗ |
| 73 | A file name does not relax the rules | LR "a file name does not relax the rules" | ✅ |
| 74 | Test file in a production folder is refused | LR "test code in a production folder is refused with the folder it belongs in" | ✅ |
| 75 | Test runner import in a production folder is refused | LR "a bun:test import in a production folder is refused" | ✅ |
| 76 | Commit with a test in a production folder is stopped | HK "hooks run the local gate" (configuration only) | ◐ |
| 77 | Test code stays free in its own folder | LR "ordinary names and test folders are not reported" | ✅ |
| 78 | Scripts follow the production rules | LR "scripts follow the production rules" | ✅ |
| 79 | Leaves are callable on their own (`ci-pipeline`) | SC "lint:rust runs the production rules" | ◐ |
| 80 | Exception check is its own leaf (`ci-pipeline`) | SC "lint:exceptions runs the exception checker" | ✅ |

**Count per file:**

| File | Count | File | Count |
|---|---|---|---|
| CK | 10 | LR | 10 |
| RG | 5 | FS | 6 |
| DR | 8 | SC | 5 |
| LC | 10 | GI | 2 |
| TC | 2 | AG | 5 |
| TL | 3 | VS | 1 |
| FC | 3 | HK | 1 |
| RS | 2 | command only | 1 |
| RR | 5 | no test | 1 |

The total is 80.

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code, except one sentence of D4 (W1)
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

| Decision | Result | Files compared |
|---|---|---|
| D1 one command, one list of kinds | Matched | `check-exceptions.ts`, `exceptions/kinds.ts`, `Taskfile.yml` |
| D2 exact content, one entry per occurrence | Matched | `exceptions/registry.ts` |
| D3 directives found in text, line by line | Matched; U+2028 and U+2029 also start a line | `exceptions/directives.ts` |
| D4 content and refusals | Table matches the code. **Mismatch** with "all the code it covers" (W1) | `exceptions/directives.ts`, `rust-attributes.ts` |
| D5 strict level lists requirements | Matched; the code is stricter on Cargo lint settings and `warn` | `lint-config.ts`, `typecheck-config.ts`, `tool-config.ts`, `strict-level.json` |
| D6 extra configuration files | Matched | `format-config.ts`, `tool-config.ts` |
| D7 what counts as production | Matched; Bun itself skips some of these files (W2) | `project.ts`, `exceptions/rust.ts` |
| D8 order of work | Matched by commit order only | `git log main..HEAD`: modules first, switch in `73bac97e` |

| Contract row | Result |
|---|---|
| `lint/exceptions.json` | Matched; 32 entries (10 suppression, 22 configuration); blank text is also refused |
| `lint/strict-level.json` | Matched (`strict-level.ts:4-24`) |
| `Finding` | Matched literally |
| `Kind` | Matched literally |
| `Entry`, `parseEntries` | Matched literally |
| `compare` | Matched literally |
| `Project`, `openProject`, `parseConfig` | Matched literally |
| `directiveFindings` | Signature matched; behaviour in W1 |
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
| Messages | Matched; newlines print as `\n`, and a non-array registry has no `[index]` |
| Deviation: 32 entries | Matched |
| Deviation: `productionModules` names | Matched |
| Deviation: `parseConfig`, `isRecord` exported | Matched |
| Deviation: `testFileOf` exported | Matched |
| Deviation: `./e2e.config.ts` | Matched |
| Deviation: unnamed `tsconfig` refused, filter sought in all web configurations | Matched |

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

**Commit range**: `239f432a..4e179423`

---

## Issues

Issues of iteration 2: C1, W1, W2, W4, W5, S1 and S2 are resolved. W3 is recorded in `design.md` and tracked in #431, W6 in #439.

The parent repeated W1 to W3 with the real tools.

**CRITICAL**

None.

**WARNING**

- **W1. An entry holds the first line of a statement that spans several lines** (`scripts/lint/exceptions/directives.ts`). With an approved `export const x = raw as {`, the target type on the later lines can change and both checks still pass.
  - *As approved:* `brainstorm.md` says "the line of code it applies to", and the scenario "Changed code drops the approval" says "the line of code". A linter directive also silences only findings that start on that line: a `debugger` two lines below was still reported.
  - *As the verifier reads it:* the requirement says "the code it applies to", and D4, reworded in iteration 3, says "all the code it covers".
  - None of the ten approved suppressions covers such a line today.
  - Fix, if the owner wants the stricter reading: refuse a directive whose covered line opens a bracket that it does not close or does not end a statement, element or block. If not: correct D4 and the requirement to say "line".
- **W2. `bun lint` skips files named `*.min.*`, `*-min.*` and `*_min.*` without a word**, and `bun fmt` some of them. `find-min.ts` with `debugger;` gives no finding. No such file is tracked. The behaviour is Bun's and older than this change. Fix: refuse such production files, as files that git ignores are refused.
- **W3. Removing `excludeFiles` widens an approved override** (`scripts/lint/exceptions/lint-config.ts`). The content names `files` only. No override for production files exists. Fix: put `excludeFiles` into the content.
- **W4. One scenario has no test**: "Lint result does not depend on an earlier typecheck". Older than this change, tracked in #439.

**SUGGESTION**

- **S1.** Add `noUncheckedSideEffectImports` to the options that must not be `false`.
- **S2.** `bun fmt` honours `prettier-ignore` in further file types (`.pcss`, `.postcss`, `.wxss`, `.xhtml`, `.mjml`, `.vue`). None is tracked. Record the limit or read them.
- **S3.** Name the short coverage of `pub async unsafe fn` and a renamed `include!` in #431; the first is there already.
- **S4.** Some Rust statements are covered into the next one. This only asks for approval more often.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting: the owner decides W1 before finalize
- [ ] FAIL: fix the cause, then re-apply

**Next step**: the owner chooses the reading of W1. Then either a small fix iteration for W1 to W3, or `/opsx-continue` in this worktree to create the finalize artifact.
