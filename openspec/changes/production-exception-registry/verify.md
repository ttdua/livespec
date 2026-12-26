# Verification Report

**Change**: `production-exception-registry`
**Verified at**: `2026-12-26 12:34`
**Iteration**: `1`
**Verifier**: parent session, with independent evidence from `superspec.verifier`

**Outcome: FAIL.** A directive that names no rule can be approved (C1), and the fresh `task check` did not pass (C2).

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

- [ ] ADDED / MODIFIED: one requirement fails (C1)
- [x] REMOVED: not applicable, no requirement is removed
- [x] RENAMED: behaviour kept under the new name

Paths are under `scripts/lint/` unless shown otherwise.

| Requirement | Status | Evidence |
|---|---|---|
| Exception registry | Pass | `check-exceptions.ts:11-23`, `exceptions/registry.ts:103`, `exceptions/kinds.ts:34` |
| Registry entries | Pass | `exceptions/registry.ts:26-91`, one entry per occurrence at `:103` onward |
| Scope of the exception check | Pass | `exceptions/project.ts:20-34, 78-118`, `exceptions/rust.ts:112` |
| Suppression directives need approval | Pass (see W1, S1) | `exceptions/directives.ts:11-28, 119-163`, `exceptions/kinds.ts:11` |
| Directives that cannot be approved | **Fail** | `exceptions/directives.ts:78-97` (C1) |
| Recorded strict level | Pass | `lint/strict-level.json`, `exceptions/strict-level.ts:4-32`, test in `lint-config.test.ts` |
| Loosened configuration needs approval | Pass | `exceptions/lint-config.ts:126`, `format-config.ts:30`, `typecheck-config.ts:87-143`, `tool-config.ts:25-73` |
| Looser lint settings | Pass (see S3) | `exceptions/lint-config.ts:36-243` |
| Configuration outside the known files | Pass | `exceptions/tool-config.ts:10-20, 75-81` |
| Configuration that cannot be approved | Pass | `format-config.ts:78-91`, `typecheck-config.ts:109-130`, `tool-config.ts:83-100` |
| Single quality command | Pass (static) | `Taskfile.yml:19, 75-78, 188`; no `scripts` in root `package.json` (`SC` test) |
| Contributor conventions | Pass (see S4) | `AGENTS.md:54-70`, `.gitignore:1-7` |
| Lint attributes in Rust production code (RENAMED, MODIFIED) | Pass | `rust-attributes.ts:214`, `exceptions/rust.ts:96-127`, `Taskfile.yml` `lint:rust` |
| Lint and format checks | Pass | `.oxlintrc.json`, `bunfig.toml`, `lint/exceptions.json`, `exceptions/format-config.ts` |

**Renamed requirement:** the old behaviour is kept. `allow` and `expect`, inner or through `cfg_attr`, are still reported and test code is still free. As modified, `expect` and `rustfmt::skip` can be approved, the report moved to `lint:exceptions` inside `task lint`, and every production `.rs` file is read, not only `crates/`.

---

## 4. Scenario Coverage

- [ ] Every scenario maps to a test: 77 scenarios, one without a test (W2)
- [ ] The project test command was run fresh in this step: it failed (C2)

**Test command**: `task check` on `3bd40777`, clean tree
**Result**: exit 201. Unit tests: 12548 pass, 4 skip, 7 fail. Rust: 268 passed, 0 failed, 3 ignored. Go: ok, cached. Lint passed. The web build did not run as a step of its own, because `task check` stops at the first failure.

The seven failures all ended at the 30 s limit, at a load average of 57 to 95:

| Test | Failed run | Green run on `0909eeed` | Alone, load 63 |
|---|---|---|---|
| `rust-rules`: refuses unwrap | 30.0 s | 1.7 s | 4.6 s |
| `scripts`: test workers default to half the cores | 30.1 s | 5.5 s | 19.9 s |
| `web-typecheck`: component and import errors | 30.0 s | 4.0 s | 15.2 s |
| `shipping-real-git`: during a push (squash) | 30.0 s | 12.4 s | 17.7 s |
| `shipping-real-git`: during a push (rebase) | 30.0 s | 11.5 s | 19.9 s |
| `shipping-real-git`: merged on the forge (squash) | 30.0 s | 6.9 s | 10.5 s |
| `shipping-real-git`: merged on the forge (rebase) | 30.0 s | 6.1 s | 11.0 s |

The code is the same as on `0909eeed`: later commits change only `openspec/`. The four files run on their own pass, 120 of 120. This points to the shared-resource class that #272 tracks.

**Legend:** ✅ covered, ◐ partial or structural, ✗ no test.

**Files:** `CK`, `RG`, `DR`, `LC`, `FC`, `TC`, `TL`, `RS` are `tests/repo/exceptions/{check,registry,directives,lint-config,format-config,typecheck-config,tool-config,rust}.test.ts`. `RR`, `LR`, `SC`, `AG`, `FS`, `GI`, `VS`, `HK` are `tests/repo/{rust-rules,lint-rules,scripts,agents-md,format-scope,gitignore,versions,hooks}.test.ts`.

#### `repo-scaffold`: added requirements (34)

| # | Scenario | Test | |
|---|---|---|---|
| 1 | Disabling the old rule does not help | CK "the acceptance example fails" | ✅ |
| 2 | Approved exception passes | RG "compare: a finding with its entry is approved" | ✅ |
| 3 | Entry that matches nothing fails | CK "an entry that matches nothing fails" | ✅ |
| 4 | Changed code drops the approval | RG "compare: changed content leaves both … unmatched" | ✅ |
| 5 | An edit elsewhere keeps the approval | RG "compare: the line number does not affect approval" | ◐ (W1) |
| 6 | A copy needs its own entry | RG "compare: two findings need two entries" | ✅ |
| 7 | Malformed entry fails | RG "parseEntries reports …" (4 tests); CK "a malformed entry fails" | ✅ |
| 8 | Test code suppresses checks freely | CK "the same example in a test file passes" | ✅ |
| 9 | Script is production code | CK "a script is checked" | ✅ |
| 10 | Suppression without an entry fails | DR table; CK "a script is checked" | ✅ |
| 11 | Type check directive in any comment form | DR "@ts-ignore after a line comment", "… triple slash", "… JSDoc", "… line 3 of a block comment" | ✅ |
| 12 | Suppression in component markup | DR "svelte-ignore in markup …", "prettier-ignore in svelte markup …" | ✅ |
| 13 | Formatter directive | DR "prettier-ignore in ts …", "… in css …" | ✅ |
| 14 | Text about a directive passes | DR "a documented directive name is not a directive" | ✅ |
| 15 | Whole-file directive cannot be approved | DR "whole-file …", "@ts-nocheck …"; RG "compare: a refused finding is reported even with its entry" | ✅ |
| 16 | Directive without a rule cannot be approved | DR "next-line directive without a rule name", "go nolint naming all"; same RG test | ◐ (C1 untested) |
| 17 | New rule must join the strict level | LC "the strict level holds every configured rule" | ✅ |
| 18 | New exclusion fails | CK "an ignore pattern fails without an entry …", "a [fmt] exclusion fails …" | ✅ |
| 19 | New test pattern fails | CK "a test pattern fails without an entry …" | ✅ |
| 20 | Loosened type check fails | TC "against a level: %s", "%s is reported when it is loose …" | ✅ |
| 21 | Loosened Clippy settings fail | TL "clippy.toml: %s", "Cargo.toml: %j" | ✅ |
| 22 | Tightening needs no approval | LC "a rule outside the level set to %p without options is accepted" (rule half only) | ◐ |
| 23 | Rule turned off fails | LC "the rule set to %p is off/warn", "a rule removed …", "… other options …"; CK "a rule turned off …" | ✅ |
| 24 | Turned off under another spelling | LC "a second spelling of a rule set to off is reported" | ✅ |
| 25 | Rule enabled by a category turned off | LC "a rule enabled only by a category is reported when it is turned off" | ✅ |
| 26 | Rule relaxed for production files | LC "an override for a pattern outside testFiles that turns a rule off is reported" | ✅ |
| 27 | Plugin or category lowered | LC "a missing plugin is reported", "a category lowered below the level is reported" | ✅ |
| 28 | Unknown lint key fails | LC "a top-level key the checker does not know is reported" | ✅ |
| 29 | Rule relaxed for test code passes | LC "an override for a pattern in testFiles that turns rules off is accepted" | ✅ |
| 30 | New rule with options must join | LC "a rule outside the level with options is reported with its value" | ✅ |
| 31 | Extra tool configuration fails | TL "a further configuration file is reported with its text: %s" | ✅ |
| 32 | Ignored tracked file is refused | FC "a tracked file that git ignores is refused" | ✅ |
| 33 | Unnamed type check configuration | TC "a nested tsconfig the strict level does not name is refused" | ✅ |
| 34 | Svelte warning filter is refused | TL "a Svelte warning filter is refused: %s" | ✅ |

#### `repo-scaffold`: modified requirements (41)

| # | Scenario | Test | |
|---|---|---|---|
| 35 | Clean clone passes check | command `task check` (parent); no clean-clone test | ◐ |
| 36 | Any failing step fails check | SC "a failing leaf fails its umbrella and is named" (fixture Taskfile), "check runs lint, test and build:web in order" | ◐ |
| 37 | Later steps do not run after a failure | SC "check runs lint, test and build:web in order" | ◐ |
| 38 | No root package scripts | SC "root package.json declares no scripts" | ✅ |
| 39 | Generated and local files stay untracked | GI "generated and local files are ignored" | ✅ |
| 40 | Example env file is not ignored | GI "example env file is not ignored" | ✅ |
| 41 | AGENTS.md names the commands | AG "names the commands" (omits `lint:go`, `test:rust`, `test:go`) | ◐ |
| 42 | AGENTS.md names layout and conventions | AG "names layout and conventions" | ✅ |
| 43 | Flaky test rule | AG "Flaky test rule" | ✅ |
| 44 | Test location rule | AG "Test location rule" | ✅ |
| 45 | Exception rule | AG "Exception rule" | ✅ |
| 46 | Lint attribute in production code fails | CK "a Rust lint attribute fails and names the file"; RR "reads an outer allow" etc. | ✅ |
| 47 | Lint attribute in test code passes | RS "skips test code and reports binaries and build scripts" | ✅ |
| 48 | Text that mentions an attribute passes | RR "reads text in a line comment", "… in a string" | ✅ |
| 49 | Approved expect passes | RR "lintAttributes covers the whole item" plus RG compare (composed, no single test) | ◐ |
| 50 | Allow and inner attributes cannot be approved | RR "lintAttributes items and refusals"; RG refused test | ✅ |
| 51 | Skipped formatting in Rust fails | RR "reports rustfmt skip" | ✅ |
| 52 | Module declared for tests and production | RS "a file of a test module declared again in its parent is production" | ✅ |
| 53 | Cast in a test list element | RR "lintAttributes reports an expect after a union used as a cast in a list" | ✅ |
| 54 | Lint error fails lint | LR "a file name does not relax the rules" (finding, not `task lint:ts` exit status) | ◐ |
| 55 | Unformatted file fails format check | FS "bun fmt covers components and leaves excluded files alone" | ✅ |
| 56 | Docs and license are not format-checked | same FS test | ✅ |
| 57 | Lint error in a component script | LR "a lint error in a component script is reported" | ✅ |
| 58 | Promise nobody awaits | LR "a call whose result is dropped in a component script is refused" | ✅ |
| 59 | Handled calls pass | LR "a handled call in a component script is accepted" | ✅ |
| 60 | Unformatted component fails | FS, same test | ✅ |
| 61 | Format command writes components | FS, same test (`bun fmt`, not `task fmt`) | ✅ |
| 62 | Vendored pack text is not format-checked | FS, same test | ✅ |
| 63 | Stray configuration file is refused | FC "stray configuration files are refused"; CK "a stray formatter configuration fails …" | ✅ |
| 64 | Lint section in bunfig.toml is refused | FC "a [lint] section is refused …", "a prettier key in a manifest is refused" | ✅ |
| 65 | Unnamed exclusion is refused | CK "an ignore pattern fails …", "a [fmt] exclusion fails …" | ✅ |
| 66 | Format command leaves excluded files alone | FS, same test | ✅ |
| 67 | No oxc packages | VS "no oxc packages" | ✅ |
| 68 | Every configured rule runs | LR "every configured rule runs" | ✅ |
| 69 | Lint result does not depend on earlier typecheck | **no test** | ✗ |
| 70 | A file name does not relax the rules | LR "a file name does not relax the rules" | ✅ |
| 71 | Test file in a production folder | LR "test code in a production folder is refused with the folder it belongs in" | ✅ |
| 72 | Test runner import in a production folder | LR "a bun:test import in a production folder is refused" | ✅ |
| 73 | Commit with a test in a production folder | HK "hooks run the local gate" (configuration only) | ◐ |
| 74 | Test code stays free in its own folder | LR "ordinary names and test folders are not reported", "a file name does not relax the rules" | ✅ |
| 75 | Scripts follow the production rules | LR "scripts follow the production rules" | ✅ |

#### `ci-pipeline` (2)

| # | Scenario | Test | |
|---|---|---|---|
| 1 | Leaves are callable on their own | SC "lint:rust runs the production rules" | ✅ |
| 2 | Exception check is its own leaf | SC "lint:exceptions runs the exception checker"; CK "the repository passes" | ✅ |

---

## 5. Design and Contract Coherence (warning only)

- [ ] Decisions in design.md match the code: D4 and D6 differ
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

| Decision | Result | Compared |
|---|---|---|
| D1 one command, list of kinds | Matched | `check-exceptions.ts`, `kinds.ts`, `Taskfile.yml` |
| D2 exact content, one entry each | Matched | `registry.ts` `compare` |
| D3 directives found in text | Matched | `directives.ts:26-28, 155-163` |
| D4 content and refusals | **Mismatch** | `directives.ts` (C1, W1, S1); the Rust rows match `rust-attributes.ts` |
| D5 strict level lists requirements | Matched; a few cases are stricter (`warn` outside the level, any non-reporting Cargo lint setting) | `lint-config.ts`, `typecheck-config.ts`, `tool-config.ts`, `strict-level.json` |
| D6 extra configuration files | **Mismatch, stricter and recorded** (S2) | `format-config.ts`, `tool-config.ts` |
| D7 what counts as production | Matched | `project.ts`, `exceptions/rust.ts`, `rust-attributes.ts` |
| D8 order of work | Matched by commit order only | `git log main..HEAD`: modules first, switch in `73bac97e` |

| Contract row | Result |
|---|---|
| `lint/exceptions.json` shape | Matched; 32 entries as the deviation records |
| `lint/strict-level.json` shape | Matched (`strict-level.ts:4-22`) |
| `Finding`, `Kind` | Matched literally |
| `Entry`, `parseEntries` | Matched literally |
| `compare` | Matched literally |
| `Project`, `openProject`, `parseConfig` | Matched |
| `directiveFindings` | Signature matched; behaviour see C1 |
| `LintAttribute` (`item`, `refusal?`) | Matched |
| `productionModules` (`{ value, nested }`) | Matched, including the deviation |
| `rustFindings`, `testFileOf` | Matched; `testFileOf` exported, `moduleFolder` no longer exported |
| `StrictLevel`, `readStrictLevel` | Matched |
| `lintConfigFindings` | Matched literally |
| `formatConfigFindings`, `strayConfigFindings` | Matched literally |
| `typecheckFindings`, `typecheckProjectFindings` | Matched literally |
| `toolConfigFindings` | Matched literally |
| `kinds` | Matched |
| `check-exceptions.ts` CLI | Matched |
| `lint:exceptions`, `lint:ts`, `lint:rust` | Matched |
| `.oxlintrc.json` | Matched, including `./e2e.config.ts` |
| Messages | Matched (`registry.ts:103` onward); newlines in content are printed as `\n` |
| Deviation: `isRecord` exported from `registry.ts` | Matched |
| Deviation: unnamed `tsconfig` refused, Svelte filter in all web configurations | Matched |

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

**Commit range**: `239f432a..3bd40777` (36 commits)

---

## Issues

**CRITICAL**

- **C1. A directive that names no rule can be approved** (`scripts/lint/exceptions/directives.ts`, `ruleText`). `// oxlint-disable-next-line --why` and `---`, also with `eslint-`, switch every rule off in `bun lint`. The checker reads `--why` as a rule name and accepts an entry for it; it must refuse it. Without an entry the directive is still reported. Fix: end the rule list at any token that starts with `--`, and add the forms to the table in `directives.test.ts`.
- **C2. The fresh test run failed**, as section 4 shows. Fix: none in this change; run `task check` again after C1, when the machine is less busy. If a test still fails, treat it as a real failure.

**WARNING**

- **W1. A string that holds `/*` widens the covered content** (`directives.ts`, `scanRow`). After `const g = "src/**";` the content of a later directive runs on to the next `*/` or the end of the file, so an unrelated edit below drops the approval. It covers too much, never too little. Fix: do not read a comment opener inside a string or template literal, without missing any directive found today.
- **W2. One scenario has no test**: "Lint result does not depend on an earlier typecheck". "Commit with a test in a production folder is stopped" and "Later steps do not run after a failure" are checked by configuration only. All three are older than this change, and `plan.md` claims too much for them. Fix: correct the map in `plan.md`. No issue tracks the missing test yet; the owner decides whether to open one.

**SUGGESTION**

- **S1.** A block comment with `-disable-line` over several lines records only its first line, while D4 says "the lines of the comment". Align D4 with the code.
- **S2.** D6 names only `apps/web/vite.config.ts`; the code reads every Vite and Svelte configuration there. Update `design.md`.
- **S3.** The scenario "Plugin or category lowered fails" should say "a category of the strict level", as D5 does.
- **S4.** `AGENTS.md` lists `svelte-ignore` and `prettier-ignore` among directives that need an entry, then says they can never be approved. Remove them from the first list.
- **S5.** Add a test that an exclusion can be removed together with its entry.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [ ] PASS_WITH_WARNINGS: proceed
- [x] FAIL: fix the cause, then re-apply (iteration 2)

**Next step**: run `/opsx-apply`, which starts fix iteration 2 of at most 5, then `/opsx-verify`.
