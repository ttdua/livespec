# Production Exception Registry Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** One checker, outside `bun lint`, that fails for every exception the owner has not approved in `lint/exceptions.json`.

**Architecture:** `scripts/lint/check-exceptions.ts` opens the project, asks each kind for findings and compares them with the registry. Kinds are pure modules under `scripts/lint/exceptions/`, each tested on its own. The old scripts keep running until Task 7 switches the gate.

**Tech Stack:** Bun 1.5.0, TypeScript, valibot 1.6.0 (already a root dependency), go-task.

## Global Constraints

- No new dependency. No change to product code.
- Every commit passes the pre-commit hook (`task fmt`, `task lint`). Never bypass a hook.
- Code under `scripts/` follows the production rules from Task 1 on: no type assertions, no `console`, no suppressions, JSDoc only. Fix a finding in code; if that seems impossible, stop and ask the owner.
- Only the 28 entries in `brainstorm.md` are approved, plus the four `no-empty` entries of #428, whose new form the owner confirmed during apply. Never add an entry or fill in `approvedBy` for anything else.
- Tests that run git use `withoutGitEnv` from `packages/repo-git/tests/support/temp`.
- English for code, comments and commits. Commit scope `repo-scaffold`, suffix `(#280)`.

## Review Focus

| Input | Expected | Pinned in |
|---|---|---|
| `// @ts-ignoreFoo`: TypeScript matches the prefix and silences the error | Reported | Task 3 |
| Files with CRLF line ends | The same content as with LF | Task 3 |
| A production `#[path = "x.rs"]` that points at the file of a test module | The file is production | Task 4 |
| `"no-console": 0` or `"allow"`, the other spellings of `off` | Reported like `off` | Task 5 |
| File names with spaces or non-ASCII letters | Read and reported under their real name | Task 2 |

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `lint/exceptions.json` | modified | Array of `{ "kind": "suppression" \| "configuration", "file": string, "content": string, "reason": string, "approvedBy": string }`; all required and non-empty, no other field | yes: #283, #284, #285 and #416 add entries and kinds |
| `lint/strict-level.json` | new | `{ "lint": { "plugins": string[], "jsPlugins": string[], "categories": Record<string, "error">, "rules": Record<string, unknown> }, "typecheck": Record<path, { "extends"?: string, "compilerOptions"?: Record<string, unknown>, "include"?: string[], "contentMappers"?: unknown }>, "clippy": Record<string, unknown> }` | yes |
| `Finding` (`exceptions/registry.ts`) | new | `{ readonly file: string; readonly line?: number; readonly content: string; readonly refusal?: string }`; `line` is 1-based; `refusal` says why no entry can approve it | yes |
| `Kind` (`exceptions/registry.ts`) | new | `{ readonly name: string; findings(project: Project): readonly Finding[] }` | yes |
| `Entry`, `parseEntries` (`exceptions/registry.ts`) | new | `type Entry = { readonly kind: string; readonly file: string; readonly content: string; readonly reason: string; readonly approvedBy: string }`; `parseEntries(raw: unknown, kinds: readonly string[]): { entries: readonly Entry[]; problems: readonly string[] }` | yes |
| `compare` (`exceptions/registry.ts`) | new | `(findings: ReadonlyMap<string, readonly Finding[]>, entries: readonly Entry[]) => readonly string[]`; the key is the kind name, the result one message per problem | yes |
| `Project`, `openProject` (`exceptions/project.ts`) | new | `type Project = { readonly root: string; readonly files: readonly string[]; readonly production: readonly string[]; readonly gitIgnored: readonly string[]; isExempt(file: string): boolean; read(file: string): string }`; `openProject(root: string): Project`; `isExempt` is true for a file under `testFiles` or a lint exclusion, whatever its extension; `parseConfig(project, file, parse)` throws with the file name (added in Task 6 for two modules) | yes |
| `directiveFindings` (`exceptions/directives.ts`) | new | `(file: string, source: string) => readonly Finding[]` | yes |
| `LintAttribute` (`rust-attributes.ts`) | modified | Adds `readonly item: string` (attribute and marked item, white space collapsed; the attribute alone when inner) and `readonly refusal?: string` | no |
| `productionModules` (`rust-attributes.ts`) | new | `(source: string) => { names: readonly { value: string; nested: boolean }[]; paths: readonly { value: string; nested: boolean }[] }`: every out-of-line `mod x;` outside test code, by name, or by the value of its `path` attribute; `nested` is true inside a block; a `path` through `cfg_attr` gives both (names carry `nested` since the Task 4 review: a nested name was resolved against the wrong folder) | no |
| `rustFindings` (`exceptions/rust.ts`) | new | `(project: Project) => readonly Finding[]`; `moduleFolder` and `testFileOf` are exported until Task 7 removes the old script | no |
| `StrictLevel`, `readStrictLevel` (`exceptions/strict-level.ts`) | new | Type of the file above; `readStrictLevel(project: Project): StrictLevel` | yes |
| `lintConfigFindings` (`exceptions/lint-config.ts`) | new | `(config: unknown, level: StrictLevel["lint"]) => readonly Finding[]` | no |
| `formatConfigFindings`, `strayConfigFindings` (`exceptions/format-config.ts`) | new | `(bunfig: unknown) => readonly Finding[]`; `(project: Project) => readonly Finding[]` | no |
| `typecheckFindings` (`exceptions/typecheck-config.ts`) | new | `(file: string, config: unknown, level: StrictLevel["typecheck"][string] \| undefined) => readonly Finding[]` | no |
| `typecheckProjectFindings` (`exceptions/typecheck-config.ts`) | new | `(project: Project, level: StrictLevel["typecheck"]) => readonly Finding[]`: every `tsconfig*.json` that is not exempt, plus those the level names and the repository lacks | no |
| `toolConfigFindings` (`exceptions/tool-config.ts`) | new | `(project: Project, clippy: StrictLevel["clippy"]) => readonly Finding[]` | no |
| `kinds` (`exceptions/kinds.ts`) | new | `readonly Kind[]`: `suppression`, `configuration` | yes |
| `scripts/lint/check-exceptions.ts` | modified | `bun scripts/lint/check-exceptions.ts [root]`, default the working directory; one problem per line on stderr; exit 1 if any, else 0. `--report` is removed: the registry is readable as it is | no |
| `lint:exceptions` | new | Taskfile leaf, `deps: [deps:node]`, command `bun scripts/lint/check-exceptions.ts` | yes |
| `lint:ts`, `lint:rust` | modified | Each loses its `bun scripts/lint/check-*.ts` command | yes |
| `.oxlintrc.json` | modified | `testFiles` and override `files` lose `scripts/**` and `packages/*/scripts/**`; `settings.livespec.exceptions` and both `livespec/approved-exceptions` lines are removed | no |

**Messages**

```text
<file>:<line>: <kind> without an approved entry in lint/exceptions.json: <content>
<file>:<line>: <kind> cannot be approved (<refusal>): <content>
lint/exceptions.json[<index>]: matches no <kind> in <file>: <content>
lint/exceptions.json[<index>]: <what is wrong with the entry>
```

`:<line>` is left out when the finding has none.

---

## Task 1: Scripts follow the production rules — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `.oxlintrc.json`, `scripts/check-web-structure.ts`, `scripts/measure-binary.ts`, `scripts/design/{create-issues,render,retitle,update-bodies,waves}.ts`, `scripts/lint/{check-exceptions,check-rust-attributes}.ts`, `packages/forge/scripts/record-gitea.ts`
- Test: `tests/repo/lint-rules.test.ts`

- [ ] **Step 1:** In `lint-rules.test.ts`, remove both patterns from `TEST_FILE_PATTERNS`, add `scripts/x.ts` and `packages/a/scripts/x.ts` to `production` in `no lint pattern can turn a file in src into test code`, and add:

  ```ts
  test("scripts follow the production rules", async () => {
    // repository configuration through lintTree, as in "a file name does not relax the rules"
    const source =
      'const m = new Map<string, string>();\nexport const x = m.get("a")!;\nconsole.log(x);\n';
    // files: scripts/x.ts and packages/a/scripts/x.ts
    expect(lines).toHaveLength(4);
    for (const rule of ["no-non-null-assertion", "no-console"]) {
      expect(lines.filter((line) => line.includes(rule))).toHaveLength(2);
    }
  });
  ```
- [ ] **Step 2:** Run `bun test tests/repo/lint-rules.test.ts`. Expected: the two tests fail.
- [ ] **Step 3:** Remove both patterns from `testFiles` and from `overrides[0].files`.
- [ ] **Step 4:** Run `bun lint --no-script --type-aware`. Expected: 20 `no-console` and 3 `strict-void-return`.
- [ ] **Step 5:** Fix them. Output: `process.stdout.write` and `process.stderr.write` with the newline the console call added. Where the script then calls `process.exit(code)`, set `process.exitCode` instead, so that piped output is not cut; what must not run after an early exit moves into an `else` branch or a function that returns. `rows.forEach((r) => …)` becomes a `for…of` loop.
- [ ] **Step 6:** Run `task lint` and `bun test tests/repo/lint-rules.test.ts tests/repo/rust-rules.test.ts`. Expected: pass.
- [ ] **Step 7:** Commit: `refactor(repo-scaffold): lint scripts as production code (#280)`.

---

## Task 2: Registry and comparison — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Create: `scripts/lint/exceptions/registry.ts`, `scripts/lint/exceptions/project.ts`
- Test: `tests/repo/exceptions/registry.test.ts`, `tests/repo/exceptions/project.test.ts`, `tests/repo/exceptions/support.ts`

**Interfaces:**
- Produces: `Finding`, `Kind`, `Entry`, `parseEntries`, `compare`, `Project`, `openProject`; for tests `temporaryProject(files: Readonly<Record<string, string>>, options?: { untracked?: readonly string[] }): Promise<string>` in `support.ts`: a git repository with the files added, a default `.oxlintrc.json` whose `testFiles` is `["tests/**", "packages/*/tests/**", "crates/*/tests/**"]`, removed after the tests.

- [ ] **Step 1:** Write failing tests for `parseEntries` with kinds `["suppression"]`: a full entry gives no problem; without `reason`, with `approvedBy: " "`, with `"extra": 1` and with `kind: "other"` each give one problem that starts with `lint/exceptions.json[0]: ` and names the field or the kind; a value that is no array gives one problem.
- [ ] **Step 2:** Write failing tests for `compare`, with `F = { file: "a.ts", line: 3, content: "x\ny" }`:

  | Findings | Entries | Messages |
  |---|---|---|
  | `F` | `F`'s entry | none |
  | `F` on line 9 | `F`'s entry | none |
  | `F` | none | `a.ts:3: suppression without an approved entry in lint/exceptions.json: x\ny` |
  | none | `F`'s entry | `lint/exceptions.json[0]: matches no suppression in a.ts: x\ny` |
  | content `x\nz` | `F`'s entry | both messages above |
  | `F` twice | one entry | one "without an approved entry" |
  | `F` twice | two entries | none |
  | `F` with `refusal: "why"` | `F`'s entry | contains `a.ts:3: suppression cannot be approved (why): x\ny` |
- [ ] **Step 3:** Write failing tests for `openProject` on a temporary repository: `src/a.ts`, `src/ü b.svelte`, `x.css`, `m.go`, `m_test.go`, `tests/t.ts`, `vendor/v.ts` with `vendor/**` in `ignorePatterns`, `notes.md`, the untracked `src/new.ts`, and a tracked file deleted from disk. `production` is exactly `m.go`, `src/a.ts`, `src/new.ts`, `src/ü b.svelte`, `x.css`, sorted. With `src/a.ts` in `.gitignore`, `gitIgnored` is `["src/a.ts"]`. `isExempt` is true for `tests/tsconfig.json` and `vendor/v.ts`, false for `src/a.ts`.
- [ ] **Step 4:** Run `bun test tests/repo/exceptions`. Expected: fails, modules are missing.
- [ ] **Step 5:** Implement. `files` comes from `git ls-files -z --cached --others --exclude-standard` without files that are gone from disk; `gitIgnored` from `git ls-files -z --cached --ignored --exclude-standard`. Source extensions: `ts tsx mts cts js jsx mjs cjs svelte css html go rs`. Patterns match with `matchesGlob`. A git failure throws with git's message.
- [ ] **Step 6:** Run `bun test tests/repo/exceptions` and `task lint`. Expected: pass.
- [ ] **Step 7:** Commit: `feat(repo-scaffold): add the exception registry and its comparison (#280)`.

---

## Task 3: Directives — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:**
- Create: `scripts/lint/exceptions/directives.ts`
- Test: `tests/repo/exceptions/directives.test.ts`

**Interfaces:**
- Consumes: `Finding`, `openProject`.
- Produces: `directiveFindings`.

- [ ] **Step 1:** Write a failing table test, `[file, source, findings]`. `D` stands for the directive line as written, trimmed.

  | Source | Content or refusal |
  |---|---|
  | `// oxlint-disable-next-line no-console -- why` / `  f();` | `D\nf();` |
  | the same with a blank line and a `//` line in between | all lines from `D` to `f();`, trimmed, without the blank one |
  | the same with CRLF | the same content as with LF |
  | `f(); // eslint-disable-line no-console` | that line, trimmed |
  | `/* oxlint-disable-next-line no-console` / `   more */` / `f();` | the three lines, trimmed |
  | `@ts-ignore`, `@ts-expect-error` after `//`, `///`, `//`+no space, `/*`, `/**`, and on line 3 of a block comment | directive line, rest of the comment, next code line |
  | `// @ts-ignoreFoo` / `f();` | reported |
  | `<!-- prettier-ignore -->` in `.svelte` and `.html`, `<!-- prettier-ignore-start -->` in `.svelte`, `/* prettier-ignore */` in `.css`, `// prettier-ignore` in `.ts` | refused: `it has no fixed end` |
  | `<!-- svelte-ignore a11y_x -->`, `// svelte-ignore a11y_x` in `.svelte` | refused: `it has no fixed end` |
  | `/* oxlint-disable no-console */`, `// eslint-disable`, `// @ts-nocheck` | refused: `it covers the rest of the file` |
  | `// oxlint-disable-next-line`, `// oxlint-disable-next-line all`, `// eslint-disable-line -- why`, `//nolint`, `//nolint:all` | refused: `it must name its rules` |
  | `f() //nolint:errcheck // why` in `.go` | that line, trimmed |
  | `//nolint:errcheck` / `func f() {` in `.go` | both lines |
  | ``/** Finds `oxlint-disable` comments. */``, `// see @ts-ignore`, `const nolint = 1;` in `.ts` | none |
- [ ] **Step 2:** Write the failing test `the repository holds exactly the approved suppressions`: `directiveFindings` over `openProject(ROOT).production` returns ten findings without a refusal: in the files of entries 1–6 of `brainstorm.md`, and in the four files that #428 added to `lint/exceptions.json` on `main` (`file-logger.ts`, `request.ts`, `telemetry/src/client.ts`, `commit-listeners.ts`).
- [ ] **Step 3:** Run `bun test tests/repo/exceptions/directives.test.ts`. Expected: fails.
- [ ] **Step 4:** Implement. A directive counts right after `//`, `/*` or `<!--`, or at the start of a line, with only white space, `/` and `*` in between; the `@ts-` names match as a prefix. Look for `nolint` only in `.go`, for the others in every other file type. Rule names end at ` -- `, `*/` or `-->`.
- [ ] **Step 5:** Run `bun test tests/repo/exceptions` and `task lint`. Expected: pass.
- [ ] **Step 6:** Commit: `feat(repo-scaffold): find suppression directives outside the linter (#280)`.

---

## Task 4: Rust attributes — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:**
- Create: `scripts/lint/exceptions/rust.ts`
- Modify: `scripts/lint/rust-attributes.ts`, `scripts/lint/check-rust-attributes.ts`
- Test: `tests/repo/rust-rules.test.ts`, `tests/repo/exceptions/rust.test.ts`

**Interfaces:**
- Consumes: `Project`, `Finding`.
- Produces: `rustFindings`; `LintAttribute.item`, `LintAttribute.refusal`, `productionModules`.

- [ ] **Step 1:** Extend the `lintAttributes` tests. Existing cases keep `line` and `text` and are compared with `toMatchObject`. New cases:

  | Source | Expected |
  |---|---|
  | `#[expect(dead_code)]\nfn a() {\n    b();\n}` | `item` is `#[expect(dead_code)] fn a() { b(); }`, no refusal |
  | `#[expect(dead_code)]\n#[inline]\nfn a() {}` | `item` holds both attributes and the function |
  | `#[cfg_attr(unix, expect(dead_code))]\nstruct A;` | `item` is attribute and struct |
  | `#[rustfmt::skip]\nfn a() {}` | reported, no refusal |
  | `#[allow(dead_code)]\nfn a() {}` | refusal ``use `#[expect]` `` |
  | `#![expect(dead_code)]`, `#![rustfmt::skip]` | refusal `it covers a whole module` |
- [ ] **Step 2:** Add failing tests for the reader's gaps:
  - `productionModules('#[cfg(not(test))]\nmod x;\n#[cfg(test)]\nmod x;\n#[path = "p.rs"]\nmod y;\n#[cfg(test)]\nmod z;\nmod a { #[path = "q.rs"] mod b; }')` is `{ names: ["x"], paths: [{ value: "p.rs", nested: false }, { value: "q.rs", nested: true }] }`.
  - `` `fn f() -> [T; 2] { [#[cfg(test)] union as T, #[expect(dead_code)] b] }` `` reports the `expect`.
- [ ] **Step 3:** Write failing tests for `rustFindings` on a temporary project: port the two cases of `describe("check-rust-attributes")` with `#[expect(dead_code)]` on a function; add three crates in which `x.rs`, a `#[cfg(test)]` module of `lib.rs`, is also production, and which all report `x.rs`: declared a second time in `lib.rs`; declared by `mod x;` in `main.rs`; and named by `#[path = "x.rs"] mod y;` in `foo.rs`. In a fourth, `lib.rs` holds the production `mod x;`, `x.rs` holds `#[cfg(test)] mod tests;`, and `x/tests.rs` is not reported. In a fifth, `mod a { #[path = "x.rs"] mod y; }` in `foo.rs` makes `x.rs` production.
- [ ] **Step 4:** Run both test files. Expected: the new tests fail.
- [ ] **Step 5:** Implement. Move `moduleFolder` and the test file selection from `check-rust-attributes.ts` to `exceptions/rust.ts`; the old script imports them until Task 7. Collect the module paths declared as test and as production over all files, then drop from the test paths each one that equals a production path; `x/tests` stays a test path when only `x` is production. A name resolves against `moduleFolder` of the declaring file, a `path` against the folder that holds it. A file named by a `path` inside a block is matched by its base name, which can only report too much. `union` is an item only when a name other than `if` or `as` follows. Every `.rs` file in `production` is checked, not only `crates/*/src`.
- [ ] **Step 6:** Run `bun test tests/repo/rust-rules.test.ts tests/repo/exceptions` and `task lint`. Expected: pass, and `rustFindings(openProject(ROOT))` is `[]`.
- [ ] **Step 7:** Commit: `feat(repo-scaffold): report Rust lint attributes as exceptions (#280)`.

---

## Task 5: Strict level, lint and format configuration — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:**
- Create: `lint/strict-level.json`, `scripts/lint/exceptions/strict-level.ts`, `scripts/lint/exceptions/lint-config.ts`, `scripts/lint/exceptions/format-config.ts`
- Test: `tests/repo/exceptions/lint-config.test.ts`, `tests/repo/exceptions/format-config.test.ts`

**Interfaces:**
- Consumes: `Finding`, `Project`.
- Produces: `StrictLevel`, `readStrictLevel`, `lintConfigFindings`, `formatConfigFindings`, `strayConfigFindings`.

- [ ] **Step 1:** Write `lint/strict-level.json` with the `lint` part: plugins, `jsPlugins`, `categories` and `rules` as `.oxlintrc.json` has them today, without `livespec/approved-exceptions`; `typecheck` and `clippy` are `{}` until Task 6.
- [ ] **Step 2:** Write a failing table test for `lintConfigFindings`. The base is a small level (`eslint/no-console: "error"`, one rule with options, one plugin, `correctness: "error"`) and a configuration that meets it.

  | Change | Content |
  |---|---|
  | `eslint/no-console` set to `off`, `allow` or `0` | `rules.no-console: off` |
  | set to `warn` or `1` | `rules.no-console: warn` |
  | removed | `rules.no-console: missing` |
  | options differ | `rules.<name>: <JSON of the value>` |
  | `no-console: "off"` added beside `eslint/no-console` | `rules.no-console: off` |
  | `no-debugger`, on only through the category, set to `off` | `rules.<name>: off` |
  | `ignorePatterns: ["a/**"]` | `ignorePatterns: a/**` |
  | `testFiles: ["tests/**"]` | `settings.livespec.testFiles: tests/**` |
  | override for `packages/**`, not in `testFiles`, with `no-console: off` | `overrides[packages/**].rules.no-console: off` |
  | the same override with a key `plugins` | `overrides[packages/**].plugins: <JSON>` |
  | override for a pattern in `testFiles` with rules off | none |
  | plugin removed | `plugins: missing <name>` |
  | `correctness: "warn"` | `categories.correctness: warn` |
  | key `extends` or another `settings` key | `<key>: <JSON>`, for example `settings.livespec.exceptions: "x"` |
  | a rule outside the level at `error`, `2` or `deny`, without options | none |
  | the same with options | `rules.<name>: <JSON of the value>` |

  Every finding has `file: ".oxlintrc.json"`.
- [ ] **Step 3:** Write failing tests on the repository: `lintConfigFindings` of `.oxlintrc.json` without its two `livespec/approved-exceptions` lines and `settings.livespec.exceptions` gives exactly the contents of entries 7–10 and 20–24; and `the strict level holds every configured rule`, which names each rule at level `error` that the level lacks (ignore `livespec/approved-exceptions` until Task 7).
- [ ] **Step 4:** Write failing tests for `format-config.ts`:
  - `formatConfigFindings` of the repository's `bunfig.toml` gives `fmt.ignorePatterns: <pattern>` for entries 11–19; with a `[lint]` section it adds a finding `lint` refused with `it overrides .oxlintrc.json`.
  - `strayConfigFindings`: move the lists and cases of `strayConfigFiles` and `hasPrettierKey` from `tests/repo/check-config.test.ts`; each stray file is refused with `the root configuration is the only one`, a `prettier` key with `bun fmt reads it`.
  - Each file in `gitIgnored` is refused with `bun lint and bun fmt skip a file that git ignores`.
- [ ] **Step 5:** Run both test files. Expected: fail.
- [ ] **Step 6:** Implement. Compare rule names by their last segment. `readStrictLevel` parses with valibot `strictObject`.
- [ ] **Step 7:** Run `bun test tests/repo/exceptions` and `task lint`. Expected: pass.
- [ ] **Step 8:** Commit: `feat(repo-scaffold): report loosened lint and format configuration (#280)`.

---

## Task 6: Type check, Clippy and other tool configuration — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4
**Difficulty:** Normal
**Blocked by:** Task 5

**Files:**
- Create: `scripts/lint/exceptions/typecheck-config.ts`, `scripts/lint/exceptions/tool-config.ts`
- Modify: `lint/strict-level.json`, `apps/web/tsconfig.json`, `apps/web/tsconfig.check.json`
- Test: `tests/repo/exceptions/typecheck-config.test.ts`, `tests/repo/exceptions/tool-config.test.ts`

**Interfaces:**
- Consumes: `StrictLevel`, `Project`, `Finding`.
- Produces: `typecheckFindings`, `typecheckProjectFindings`, `toolConfigFindings`.

- [ ] **Step 1:** Fill the level. `typecheck` holds the five `tsconfig*.json` outside test code and lint exclusions:

  | File | Level |
  |---|---|
  | `tsconfig.json` | `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `noImplicitReturns`, all `true`; its current `include` |
  | `apps/web/tsconfig.json` | `extends`, the same six options, its current `include` |
  | `apps/web/tsconfig.check.json` | `extends`, `contentMappers` |
  | `crates/pi-acp/tsconfig.json`, `scripts/design/tsconfig.json` | `extends`, `include` |

  `clippy` holds both values of `clippy.toml`.
- [ ] **Step 2:** Write a failing table test for `typecheckFindings`: a required option missing gives `compilerOptions.strict: missing`; `false` gives `compilerOptions.strict: false`; each flag of the strict family set to `false` is reported, with and without a level (`strict`, `alwaysStrict`, `noImplicitAny`, `noImplicitThis`, `strictBindCallApply`, `strictBuiltinIteratorReturn`, `strictFunctionTypes`, `strictNullChecks`, `strictPropertyInitialization`, `useUnknownInCatchVariables`); `skipLibCheck: true` and `noCheck: true` are reported; each `exclude` pattern gives `exclude: <pattern>`; a missing folder gives `include: missing <pattern>`; another `extends` or `contentMappers` gives `<key>: <JSON>`; a further `include` pattern and a comment in the file give nothing. For `typecheckProjectFindings`: a file under `tests/` is not read, and one that only the level names gives `missing`.
- [ ] **Step 3:** Write failing tests for `toolConfigFindings` on a temporary project:
  - `clippy.toml` with `allow-unwrap-in-consts = true` gives `allow-unwrap-in-consts: true`; without the key `…: missing`; an unknown key is reported.
  - `Cargo.toml` with `dead_code = "allow"` under `[lints.rust]`, or `{ level = "allow", priority = 1 }` under `[workspace.lints.clippy]`, gives `lints.rust.dead_code: allow` and `workspace.lints.clippy.<name>: allow`; `deny` gives nothing.
  - `crates/a/clippy.toml`, `.clippy.toml`, `rustfmt.toml`, `.rustfmt.toml`, `.cargo/config.toml`, `.cargo/config` and `.golangci.yml` (also `yaml`, `toml`, `json`) each give one finding whose content is the trimmed text of the file.
  - `apps/web/vite.config.ts` that holds the word `warningFilter` or `onwarn` is refused with `it hides Svelte warnings`.
- [ ] **Step 4:** Write the failing test on the repository: `typecheckProjectFindings` and `toolConfigFindings` together give exactly entries 25–28; `tests/repo/fixtures/typecheck-error/tsconfig.json` is not among them.
- [ ] **Step 5:** Run both test files. Expected: fail.
- [ ] **Step 6:** Implement with `Bun.JSONC.parse` and `Bun.TOML.parse`. Remove `src/service-worker` from both web files.
- [ ] **Step 7:** Run `bun test tests/repo/exceptions`, `task lint:types:web` and `task lint`. Expected: pass.
- [ ] **Step 8:** Commit: `feat(repo-scaffold): report loosened type check and tool configuration (#280)`.

---

## Task 7: Switch the gate to the checker — implements 7

**Covers:** 7.1, 7.2, 7.3, 7.4, 7.5
**Difficulty:** Normal
**Blocked by:** Task 3, Task 4, Task 6

**Files:**
- Create: `scripts/lint/exceptions/kinds.ts`, `tests/repo/exceptions/check.test.ts`
- Modify: `scripts/lint/check-exceptions.ts`, `scripts/lint/livespec-plugin.ts`, `lint/exceptions.json`, `.oxlintrc.json`, `Taskfile.yml`, `AGENTS.md`, `tests/repo/{scripts,lint-rules,rust-rules,check-config,agents-md}.test.ts`, `tests/repo/exceptions/lint-config.test.ts`
- Delete: `scripts/lint/check-rust-attributes.ts`, `tests/repo/fixtures/lint-config/{exceptions,stale-exceptions,production.oxlintrc}.json`, `tests/repo/fixtures/lint/{production,testing}/`

**Interfaces:**
- Consumes: every contract above.
- Produces: `kinds`, the leaf `lint:exceptions`.

- [ ] **Step 1:** Change `scripts.test.ts`: `lint:exceptions` in `CONTRACT` and as the last leaf of `lint`; `lint:ts` is exactly the `bun lint` command; `lint:rust` is its three `cargo` commands; `lint:exceptions` is `bun scripts/lint/check-exceptions.ts`.
- [ ] **Step 2:** Write failing tests in `check.test.ts` that run the script on a temporary project with a strict level and a registry:
  - `the acceptance example fails`: `packages/a/src/c.ts` with the two lines of #280 gives exit 1 and a message that names the file and `it covers the rest of the file`.
  - `the same example in a test file passes`.
  - `a rule turned off, an ignore pattern and a test pattern each fail without an entry`, and each passes with one.
  - `an entry that matches nothing fails`; `a malformed entry fails`; `a script is checked`.
  - `the repository passes`: exit 0 and empty stderr on `ROOT`.
- [ ] **Step 3:** Add to `agents-md.test.ts` the test `Exception rule`: the text holds `lint/exceptions.json`, `lint/strict-level.json`, `task lint:exceptions` and `waits for the owner's approval`.
- [ ] **Step 4:** Run the three files. Expected: the new tests fail.
- [ ] **Step 5:** Implement `kinds.ts` (`suppression`: directives over `production` plus Rust; `configuration`: Tasks 5 and 6) and rewrite `check-exceptions.ts`. When `parseEntries` reports problems, print them and exit 1 without calling `compare`, whose messages number the entries of a whole registry.
- [ ] **Step 6:** Rewrite `lint/exceptions.json`: entries 1–6 with their current `reason` and `approvedBy` and the content the checker reports; entries 7–28 with the reasons in `brainstorm.md` and `approvedBy: "ttdua"`. The four `no-empty` entries of #428 are carried over the same way; their content is `// oxlint-disable-next-line eslint/no-empty` and `} catch {}`. If the checker reports anything else, stop and ask the owner.
- [ ] **Step 7:** Add the leaf; drop the two old commands; delete the old script and fixtures. Remove from the plugin `approved-exceptions`, its helpers and its header text, and from `.oxlintrc.json` its two rule lines and `settings.livespec.exceptions`. In the override, write `e2e.config.ts` as `./e2e.config.ts`, because `bun lint` matches a pattern without a slash at any depth; adjust `no lint pattern can turn a file in src into test code` in `lint-rules.test.ts` and drop the matching rewrite in `lint-config.test.ts`. Delete the four tests of the old rule in `lint-rules.test.ts`, `describe("check-rust-attributes")`, and the temporary exemptions of Task 5 Step 3. From `check-config.test.ts` delete what moved to `format-config.test.ts`: `no other file configures lint or format`, `stray configuration files are recognised`, `a manifest with a prettier key is recognised` and `files with non-ASCII names are listed`, with their helpers.
- [ ] **Step 8:** Update `AGENTS.md`: the `task lint` line names `lint:exceptions`; the lint and Rust convention lines describe the registry, the strict level (a new rule goes into both files), what cannot be approved, `scripts/**` as production code, and that an agent proposes an entry and waits for the owner's approval.
- [ ] **Step 9:** Run `task check`. Expected: exit 0.
- [ ] **Step 10:** Show each acceptance criterion with `task lint` on a deliberate violation, one at a time, reverting each: the example of #280; `eslint/no-console` off; a new `ignorePatterns` entry; a new `testFiles` pattern; an entry that matches nothing; a suppression in a test file (passes). Keep the output for `verify.md`.
- [ ] **Step 11:** Commit: `feat(repo-scaffold): check every exception outside the linter (#280)`.

---

## Scenario → test

**`repo-scaffold`, added**

- Disabling the old rule does not help → `check.test.ts`, the acceptance example fails
- Approved exception passes; Entry that matches nothing fails; Changed code drops the approval; An edit elsewhere keeps the approval; A copy needs its own entry → `registry.test.ts`, the `compare` table
- Malformed entry fails → `registry.test.ts`, `parseEntries`; `check.test.ts`
- Test code suppresses checks freely; Script is production code → `check.test.ts`
- Suppression without an entry fails; Type check directive in any comment form; Suppression in component markup; Formatter directive; Every formatted file type is read; Text about a directive passes; Whole-file directive cannot be approved; Directive over several lines cannot be approved; Statement over several lines cannot be approved; Directive beside code cannot be approved; Directive without a rule cannot be approved → `directives.test.ts`; that no entry lifts a refusal → `registry.test.ts`
- New rule must join the strict level → `lint-config.test.ts`, the strict level holds every configured rule
- Rule turned off fails; Rule turned off under another spelling fails; Rule enabled by a category turned off fails; Rule relaxed for production files fails; New test pattern fails; Plugin or category lowered fails; Unknown lint key fails; New rule with options must join the strict level; Tightening needs no approval; Rule relaxed for test code passes → `lint-config.test.ts`
- New exclusion fails → `lint-config.test.ts`, `format-config.test.ts`
- Loosened type check fails; Unnamed type check configuration is refused → `typecheck-config.test.ts`
- Loosened Clippy settings fail; Extra tool configuration fails; Svelte warning filter is refused → `tool-config.test.ts`
- File name that lint skips is refused → `format-config.test.ts`
- Script block that the formatter skips is refused → `format-config.test.ts`
- Rust code from another file is refused; Line break in a covered item drops the approval → `rust-rules.test.ts`, `exceptions/rust.test.ts`, `check.test.ts`
- Ignored tracked file is refused → `project.test.ts`, `format-config.test.ts`

**`repo-scaffold`, modified**

- Clean clone passes check → `task check` in Task 7 Step 9
- Any failing step fails check; Later steps do not run after a failure; No root package scripts → existing `scripts.test.ts`; the first two by the order of the steps and a failing fixture
- Generated and local files stay untracked; Example env file is not ignored → existing `gitignore.test.ts`
- AGENTS.md names the commands; AGENTS.md names layout and conventions; Flaky test rule; Test location rule → existing `agents-md.test.ts`
- Exception rule → `agents-md.test.ts`, new
- Lint attribute in production code fails lint; Lint attribute in test code passes; Text that mentions an attribute passes; Approved expect passes; Allow and inner attributes cannot be approved; Attribute on a module file cannot be approved; Skipped formatting in Rust fails; Module declared for tests and for production; Cast in a test list element → `rust-rules.test.ts`, `exceptions/rust.test.ts`
- Scripts follow the production rules → `lint-rules.test.ts`, new
- Stray configuration file is refused; Lint section in bunfig.toml is refused; Unnamed exclusion is refused → `format-config.test.ts`, `lint-config.test.ts`
- Unformatted file fails format check; Docs and license are not format-checked; Unformatted component fails format check; Format command writes components; Vendored pack text is not format-checked; Format command leaves excluded files alone → existing `format-scope.test.ts`
- Lint error fails lint; Lint error in a component script fails lint; Promise nobody awaits in a component script fails lint; Handled calls in a component script pass lint; Every configured rule runs; A file name does not relax the rules; Test file in a production folder is refused; Test runner import in a production folder is refused; Test code stays free in its own folder → existing `lint-rules.test.ts`
- No oxc packages → existing `versions.test.ts`
- Commit with a test in a production folder is stopped → `hooks.test.ts` checks the hook configuration only
- Lint result does not depend on an earlier typecheck → no test; the scenario is older than this change and has its own issue

**`ci-pipeline`, modified**

- Leaves are callable on their own; Exception check is its own leaf → `scripts.test.ts`
