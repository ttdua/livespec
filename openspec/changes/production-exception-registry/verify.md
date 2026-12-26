# Verification Report

**Change**: `production-exception-registry`
**Verified at**: `2026-12-26 22:10`
**Iteration**: `2`
**Verifier**: parent session, with independent evidence from `superspec.verifier`

**Outcome: FAIL.** The fresh tests pass, but an approved `-disable-line` directive can silence more rules later without a new approval (C1).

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

- [ ] ADDED / MODIFIED: "Suppression directives need approval" fails (C1); the Rust requirement misses unusual inputs (W1, W2, W3)
- [x] REMOVED: not applicable, no requirement is removed
- [x] RENAMED: behaviour kept under the new name

Paths are under `scripts/lint/` unless shown otherwise.

| Requirement | Status | Implementation |
|---|---|---|
| Exception registry | Pass | `check-exceptions.ts:11-23`, `exceptions/registry.ts:103-137`, `exceptions/kinds.ts:11-36` |
| Registry entries | Pass | `exceptions/registry.ts:26-91`; one entry per occurrence at `:103-137` |
| Scope of the exception check | Pass | `exceptions/project.ts:20-34, 78-118`; `exceptions/rust.ts:96-127` |
| Suppression directives need approval | **Fail** (C1; also W4, W5) | `exceptions/directives.ts:11-28, 154-198` |
| Directives that cannot be approved | Pass | `exceptions/directives.ts:29-33, 106-128` |
| Recorded strict level | Pass | `lint/strict-level.json`, `exceptions/strict-level.ts:4-32`, `tests/repo/exceptions/lint-config.test.ts:302` |
| Loosened configuration needs approval | Pass (S1) | `exceptions/lint-config.ts:126-148`, `format-config.ts:30-58`, `typecheck-config.ts:54-101`, `tool-config.ts:25-73` |
| Looser lint settings | Pass | `exceptions/lint-config.ts:36-243` |
| Configuration outside the known files | Pass | `exceptions/tool-config.ts:10-20, 75-81` |
| Configuration that cannot be approved | Pass | `exceptions/format-config.ts:78-91`, `typecheck-config.ts:109-127`, `tool-config.ts:83-100` |
| Single quality command (MODIFIED) | Pass (static) | `Taskfile.yml:19-24, 75-78, 188-192`; `scripts.test.ts:415` |
| Contributor conventions (MODIFIED) | Pass | `AGENTS.md:54-55, 67-70`, `.gitignore` |
| Lint attributes in Rust production code (RENAMED, MODIFIED) | **Fail** on unusual inputs (W2, W3; also W1) | `rust-attributes.ts:203-239`, `exceptions/rust.ts:96-127`, `Taskfile.yml:173-180` |
| Lint and format checks (MODIFIED) | Pass | `.oxlintrc.json`, `bunfig.toml`, `lint/exceptions.json`, `exceptions/format-config.ts:30-91` |
| Grouped task names (`ci-pipeline`, MODIFIED) | Pass | `Taskfile.yml:75-78, 188-192` |

**Renamed requirement:** the old behaviour is kept under the new name, as modified.
- `allow` and `expect`, outer, inner or through `cfg_attr`, are still reported, and test code is still free.
- The report moved from `lint:rust` to `lint:exceptions` inside `task lint`.
- Outer `expect` and `rustfmt::skip` are now approvable.
- Every production `.rs` file is read.

---

## 4. Scenario Coverage

- [ ] Every scenario maps to a test: 77 scenarios, one without a test (W6, #439)
- [x] The project test command was run fresh in this step

**Test command**: `task check` on `40ceb115`, clean tree
**Result**: exit 0. Unit tests: 12882 pass, 4 skip, 0 fail. Rust: 268 passed, 0 failed, 3 ignored. Go: ok, cached. Load average 38 to 75 during the run.

The checker alone, `bun scripts/lint/check-exceptions.ts`: exit 0, no output.

**Count:** `repo-scaffold` 75 (34 added, 41 modified or renamed); `ci-pipeline` 2.

**Files:** `tests/repo/exceptions/`: `CK` check, `RG` registry, `DR` directives, `LC` lint-config, `FC` format-config, `TC` typecheck-config, `TL` tool-config, `RS` rust (each `.test.ts`). `tests/repo/`: `RR` rust-rules, `LR` lint-rules, `SC` scripts, `AG` agents-md, `FS` format-scope, `GI` gitignore, `VS` versions, `HK` hooks (each `.test.ts`).

**Legend:** ✅ covered, ◐ partial, composed or structural, ✗ no test.

#### `repo-scaffold`

| # | Scenario | Test | |
|---|---|---|---|
| 1 | Disabling the old rule does not help | CK "the acceptance example fails" | ◐ |
| 2 | Approved exception passes | RG "compare: a finding with its entry is approved" | ✅ |
| 3 | Entry that matches nothing fails | CK "an entry that matches nothing fails" | ✅ |
| 4 | Changed code drops the approval | RG "compare: changed content leaves both the finding and the entry unmatched" | ✅ (not for C1) |
| 5 | An edit elsewhere keeps the approval | RG "compare: the line number does not affect approval" | ✅ |
| 6 | A copy needs its own entry | RG "compare: two findings need two entries" | ✅ |
| 7 | Malformed entry fails | RG "parseEntries reports a missing reason", "parseEntries reports a blank approvedBy", "parseEntries reports an unknown field", "parseEntries reports a kind that is not registered"; CK "a malformed entry fails" | ✅ |
| 8 | Test code suppresses checks freely | CK "the same example in a test file passes" | ✅ |
| 9 | Script is production code | CK "a script is checked" | ✅ |
| 10 | Suppression without an entry fails | CK "a script is checked", "content over several lines is reported on one line, escaped as in the registry" | ✅ |
| 11 | Type check directive in any comment form | DR "@ts-ignore after a line comment", "@ts-expect-error after a triple slash", "@ts-ignore inside a one-line block comment", "@ts-expect-error inside a JSDoc comment", "@ts-ignore on line 3 of a block comment" | ✅ |
| 12 | Suppression in component markup | DR "svelte-ignore in markup has no fixed end", "prettier-ignore in svelte markup has no fixed end" | ✅ |
| 13 | Formatter directive | DR "prettier-ignore in ts has no fixed end", "prettier-ignore in css has no fixed end" | ✅ |
| 14 | Text about a directive passes | DR "a documented directive name is not a directive" | ✅ |
| 15 | Whole-file directive cannot be approved | DR "whole-file oxlint-disable covers the rest of the file", "@ts-nocheck covers the rest of the file"; RG "compare: a refused finding is reported even with its entry" | ✅ |
| 16 | Directive without a rule cannot be approved | DR "next-line directive without a rule name", `oxlint-disable-next-line with "--why" names no rule`, "go nolint naming all"; same RG test | ✅ |
| 17 | New rule must join the strict level | LC "the strict level holds every configured rule" | ✅ |
| 18 | New exclusion fails | CK "an ignore pattern fails without an entry and passes with one", "a [fmt] exclusion fails and names the file" | ✅ |
| 19 | New test pattern fails | CK "a test pattern fails without an entry and passes with one" | ✅ |
| 20 | Loosened type check fails | TC "against a level: %s", "%s is reported when it is loose, with and without a level" | ✅ |
| 21 | Loosened Clippy settings fail | TL "clippy.toml: %s", "Cargo.toml: %j" | ✅ |
| 22 | Tightening needs no approval | LC "a rule outside the level set to %p without options is accepted"; CK "an ignore pattern removed with its entry passes" | ◐ |
| 23 | Rule turned off fails | LC "the rule set to %p is off", "the rule set to %p is warn", "a rule removed from the configuration is missing", "a rule with other options is reported with its value" | ✅ |
| 24 | Rule turned off under another spelling fails | LC "a second spelling of a rule set to off is reported" | ✅ |
| 25 | Rule enabled by a category turned off fails | LC "a rule enabled only by a category is reported when it is turned off" | ✅ |
| 26 | Rule relaxed for production files fails | LC "an override for a pattern outside testFiles that turns a rule off is reported" | ✅ |
| 27 | Plugin or category lowered fails | LC "a missing plugin is reported", "a category lowered below the level is reported" | ✅ |
| 28 | Unknown lint key fails | LC "a top-level key the checker does not know is reported" | ✅ |
| 29 | Rule relaxed for test code passes | LC "an override for a pattern in testFiles that turns rules off is accepted" | ✅ |
| 30 | New rule with options must join the strict level | LC "a rule outside the level with options is reported with its value" | ✅ |
| 31 | Extra tool configuration fails | TL "a further configuration file is reported with its text: %s" | ✅ |
| 32 | Ignored tracked file is refused | FC "a tracked file that git ignores is refused" | ✅ |
| 33 | Unnamed type check configuration is refused | TC "a nested tsconfig the strict level does not name is refused" | ✅ |
| 34 | Svelte warning filter is refused | TL "a Svelte warning filter is refused: %s" | ✅ |
| 35 | Clean clone passes check | command `task check` (parent); no clean-clone test | ◐ |
| 36 | Any failing step fails check | SC "a failing leaf fails its umbrella and is named", "check runs lint, test and build:web in order" | ◐ |
| 37 | Later steps do not run after a failure | SC "check runs lint, test and build:web in order" | ◐ |
| 38 | No root package scripts | SC "root package.json declares no scripts" | ✅ |
| 39 | Generated and local files stay untracked | GI "generated and local files are ignored" | ✅ |
| 40 | Example env file is not ignored | GI "example env file is not ignored" | ✅ |
| 41 | AGENTS.md names the commands | AG "names the commands" | ◐ |
| 42 | AGENTS.md names layout and conventions | AG "names layout and conventions" | ✅ |
| 43 | Flaky test rule | AG "Flaky test rule" | ✅ |
| 44 | Test location rule | AG "Test location rule" | ✅ |
| 45 | Exception rule | AG "Exception rule" | ✅ |
| 46 | Lint attribute in production code fails lint | CK "a Rust lint attribute fails and names the file"; RR "lintAttributes > reads an outer allow", "lintAttributes > reads an allow through cfg_attr" | ✅ |
| 47 | Lint attribute in test code passes | RS "skips test code and reports binaries and build scripts" | ✅ |
| 48 | Text that mentions an attribute passes | RR "lintAttributes > reads text in a line comment", "lintAttributes > reads text in a string" | ✅ |
| 49 | Approved expect passes | RR "lintAttributes covers the whole item > a let with an if" (and the other shapes), with the RG compare tests | ◐ |
| 50 | Allow and inner attributes cannot be approved | RR "lintAttributes items and refusals > reports an allow", "lintAttributes items and refusals > reports an inner expect"; RG refused test | ✅ |
| 51 | Skipped formatting in Rust fails | RR "lintAttributes items and refusals > reports rustfmt skip" | ✅ (W2) |
| 52 | Module declared for tests and for production | RS "a file of a test module declared again in its parent is production" | ✅ |
| 53 | Cast in a test list element | RR "lintAttributes reports an expect after a union used as a cast in a list" | ✅ |
| 54 | Lint error fails lint | LR "a file name does not relax the rules" (asserts the finding, not the exit status) | ◐ |
| 55 | Unformatted file fails format check | FS "bun fmt covers components and leaves excluded files alone" | ✅ |
| 56 | Docs and license are not format-checked | same FS test | ✅ |
| 57 | Lint error in a component script fails lint | LR "a lint error in a component script is reported" | ✅ |
| 58 | Promise nobody awaits in a component script fails lint | LR "a call whose result is dropped in a component script is refused" | ✅ |
| 59 | Handled calls in a component script pass lint | LR "a handled call in a component script is accepted" | ✅ |
| 60 | Unformatted component fails format check | same FS test | ✅ |
| 61 | Format command writes components | same FS test (runs `bun fmt`, not `task fmt`) | ◐ |
| 62 | Vendored pack text is not format-checked | same FS test | ✅ |
| 63 | Stray configuration file is refused | FC "stray configuration files are refused"; CK "a stray formatter configuration fails and names the file" | ✅ |
| 64 | Lint section in bunfig.toml is refused | FC "a [lint] section is refused because it overrides .oxlintrc.json", "a prettier key in a manifest is refused" | ✅ |
| 65 | Unnamed exclusion is refused | CK "an ignore pattern fails without an entry and passes with one", "a [fmt] exclusion fails and names the file" | ✅ |
| 66 | Format command leaves excluded files alone | same FS test | ✅ |
| 67 | No oxc packages | VS "no oxc packages" | ✅ |
| 68 | Every configured rule runs | LR "every configured rule runs" | ✅ |
| 69 | Lint result does not depend on an earlier typecheck | **no test** (#439) | ✗ |
| 70 | A file name does not relax the rules | LR "a file name does not relax the rules" | ✅ |
| 71 | Test file in a production folder is refused | LR "test code in a production folder is refused with the folder it belongs in" | ✅ |
| 72 | Test runner import in a production folder is refused | LR "a bun:test import in a production folder is refused" | ✅ |
| 73 | Commit with a test in a production folder is stopped | HK "hooks run the local gate" (configuration only) | ◐ |
| 74 | Test code stays free in its own folder | LR "ordinary names and test folders are not reported", "a file name does not relax the rules" | ✅ |
| 75 | Scripts follow the production rules | LR "scripts follow the production rules" | ✅ |

#### `ci-pipeline`

| # | Scenario | Test | |
|---|---|---|---|
| 1 | Leaves are callable on their own | SC "lint:rust runs the production rules" | ✅ |
| 2 | Exception check is its own leaf | SC "lint:exceptions runs the exception checker"; CK "the repository passes" | ✅ |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code; the row of D4 for `-disable-line` describes the unsafe behaviour of C1
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

| Decision | Result | Files compared |
|---|---|---|
| D1 one command, list of kinds | Matched | `check-exceptions.ts`, `kinds.ts`, `Taskfile.yml` |
| D2 exact content, one entry per occurrence | Matched | `registry.ts` |
| D3 directives found in text | Matched, including the literal rules | `directives.ts:26-90` |
| D4 content and refusals | Matched as reworded, but the `-line` row is unsafe (C1) | `directives.ts`, `rust-attributes.ts` |
| D5 strict level lists requirements | Matched; stricter in places (`warn` outside the level, any non-reporting Cargo setting) | `lint-config.ts`, `typecheck-config.ts`, `tool-config.ts`, `strict-level.json` |
| D6 extra configuration files | Matched | `format-config.ts`, `tool-config.ts` |
| D7 what counts as production | Matched | `project.ts`, `exceptions/rust.ts`, `rust-attributes.ts` |
| D8 order of work | Matched by commit order only | `git log main..HEAD`: modules first, switch in `73bac97e` |

| Contract row | Result |
|---|---|
| `lint/exceptions.json` | Matched; 32 entries (10 suppression, 22 configuration), as the deviation records. Blank strings are also refused |
| `lint/strict-level.json` | Matched (`strict-level.ts:4-22`) |
| `Finding` | Matched literally |
| `Kind` | Matched literally |
| `Entry`, `parseEntries` | Matched literally |
| `compare` | Matched literally |
| `Project`, `openProject` | Matched |
| `directiveFindings` | Signature matched; behaviour in C1 |
| `LintAttribute` | Matched (`item`, `refusal?`) |
| `productionModules` | Matched literally (`{ value, nested }`) |
| `rustFindings` | Matched; `testFileOf` exported (recorded), `moduleFolder` no longer exported |
| `StrictLevel`, `readStrictLevel` | Matched |
| `lintConfigFindings` | Matched |
| `formatConfigFindings`, `strayConfigFindings` | Matched literally |
| `typecheckFindings` | Matched |
| `typecheckProjectFindings` | Matched; also refuses unnamed files (recorded) |
| `toolConfigFindings` | Matched literally |
| `kinds` | Matched |
| `check-exceptions.ts` CLI | Matched |
| `lint:exceptions` | Matched |
| `lint:ts`, `lint:rust` | Matched |
| `.oxlintrc.json` | Matched; `./e2e.config.ts` recorded |
| Messages | Matched (`registry.ts:43-137`); newlines print as `\n` |
| Deviation: `parseConfig`, `isRecord` exported | Matched |
| Deviation: unnamed `tsconfig` refused, Svelte filter in all web configs | Matched |

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

**Commit range**: `239f432a..40ceb115`

---

## Issues

Issues of iteration 1: C1, C2, W1 and S2 to S5 are resolved. W2 is tracked in #439. S1 was closed by changing the wording of D4 to match the code, which was wrong: the behaviour itself is the defect C1 below.

The parent repeated C1, W1, W2, W3 and W5 with the real tools. W4 rests on the verifier's run.

**CRITICAL**

- **C1. Rules on a later line of a `-disable-line` comment need no approval** (`scripts/lint/exceptions/directives.ts`, `directiveAt`). `bun lint` reads the rule names of `/* oxlint-disable-line no-console,` / ` no-debugger */` from both lines; the content holds only the first. Once the first line is approved, a second line silences more rules, and both `lint:exceptions` and `bun lint` pass. The same holds for `eslint-disable-line`, with or without the comma. The `-next-line` form is safe: its content holds the whole comment. Fix: refuse a `-line` directive whose block comment does not close on its own line, state it in the spec and in D4, and test both tools.

**WARNING**

- **W1. An outer attribute on `mod child;` approves a whole file** (`scripts/lint/rust-attributes.ts`). The content is `#[expect(dead_code)] mod child;` while the attribute covers all of `child.rs`, now and later; `#[rustfmt::skip]` likewise. An inner attribute with the same reach is refused. Fix: refuse both on an out-of-line `mod x;`.
- **W2. Rust forms the checker does not see**: `#[rustfmt::r#skip]` and the legacy `rustfmt_skip` through `cfg_attr` skip formatting; an `async |x|` closure under `#[cfg(test)]` in a list hides a later production attribute. Fix: match the two names, read `async |` and `async move |` as expressions, one test each.
- **W3. A macro can produce `allow` unseen**: `#[$l(dead_code)]` with `m!(allow)` passes Clippy, although #431 says that Clippy reports a produced `allow`. Fix: correct #431 and list the limit in `design.md`.
- **W4. `.htm`, `.scss` and `.less` files are not read**, although `bun fmt` honours `prettier-ignore` in them. None is tracked today. Fix: add the extensions in `project.ts`.
- **W5. A type check directive after U+2028 or U+2029 in a block comment is missed.** `bun check` honours it. `task lint` still fails through `no-irregular-whitespace`, whose own suppression would need an entry. Fix: treat both as line starts when looking for directives.
- **W6. One scenario has no test**: "Lint result does not depend on an earlier typecheck". Older than this change, tracked in #439.

**SUGGESTION**

- **S1.** `compilerOptions.outDir` in a configuration without `exclude` can leave a source folder out of the type check. Report `outDir` and `declarationDir` as looser settings.
- **S2.** Assertions that show only part of a scenario: assert the directive text in the acceptance example, add `lint:go`, `test:rust` and `test:go` to the `AGENTS.md` test, and add an end-to-end test of an approved `#[expect]` whose item then changes.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [ ] PASS_WITH_WARNINGS: proceed
- [x] FAIL: fix the cause, then re-apply (iteration 3)

**Next step**: run `/opsx-apply`, which starts fix iteration 3 of at most 5, then `/opsx-verify`.
