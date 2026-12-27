## Context

`brainstorm.md` holds the agreed design, the approved entries and the alternatives. This document covers how the checker works.

Trials on Bun 1.5.0 that shaped the decisions:

| Trial | Result |
|---|---|
| Nested `packages/a/.oxlintrc.json` that turns a rule off | Takes effect: `bun lint` reports nothing |
| `"eslint/no-debugger": "error"` followed by `"no-debugger": "off"` | The second spelling wins |
| Override for `packages/**` that turns the rule off by its short name | Takes effect |
| `// prettier-ignore` in `.ts`, `<!-- prettier-ignore-start -->` in `.svelte` | Switch the formatter off |
| `prettier-ignore` in `.css` and `.html` | Switches the formatter off; in `.toml` and `.jsonc` it has no effect |
| Tracked file matched by `.gitignore` or `.git/info/exclude` | `bun lint` and `bun fmt` skip it silently; an `.ignore` file has no effect |
| `[lint.rules]` in `bunfig.toml` turns a rule off | Takes effect, `.oxlintrc.json` is overridden |
| `// oxfmt-ignore`, `/* eslint rule: off */` | Have no effect |
| `/* @ts-ignore */`, `/** @ts-expect-error */`, `/// @ts-ignore`, and the directive on a later line of a block comment | All silence the type checker |
| `// @TS-NOCHECK` | Switches the type check off; other directives in capitals have no effect |
| Nested `tsconfig.json` in a package folder | Type-aware `bun lint` reads the nearest one, so its findings change |
| Override pattern without a slash, `e2e.config.ts` | Matches at any depth in `bun lint`; `./e2e.config.ts` matches the root file only |
| Scan of the 1950 production files for directives after a comment opener or at a line start | 0.5 s; exactly the six known suppressions, no false report |

## Goals / Non-Goals

**Goals:**

- Nothing written in a checked file can switch the check off.
- When the checker cannot decide, it reports. It may report too much, never too little.
- A new kind is one new module and one line in a list.

**Non-Goals:**

- Judging who approved an entry (#279).
- Protecting the checker, the strict level or the commands in `Taskfile.yml` from edits. Repository tests pin the commands; #279 adds the owner's review.

## Decisions

### D1. One command, one list of kinds

`scripts/lint/check-exceptions.ts` is the entry point. It opens the project, asks every kind for its findings, and compares them with the registry. A kind is a name and a function from the project to findings, so #284 and #285 add a module and a list item.

`task lint` runs it as its own leaf, `lint:exceptions`. It replaces the second command of `lint:ts` and the last command of `lint:rust`, so those two leaves only run their own tools.

### D2. A finding is approved by exact content, one entry per occurrence

An entry approves a finding when `kind`, `file` and `content` are equal. Line numbers appear in messages but never in the registry, so an edit elsewhere keeps the approval.

Each entry approves one occurrence. Without this, approving one cast would also approve every identical copy in the same file.

A finding can also be *refused*, which no entry lifts. Its message says why.

### D3. Directives are found in the text, not in a syntax tree

The checker looks for a directive right after `//`, `/*` or `<!--`, or at the start of a line, where it may be a later line of a block comment.

| Alternative | Why not |
|---|---|
| TypeScript parser and Svelte compiler | The Svelte compiler is a dependency of `apps/web` only, so the root would need a new dependency. Any place where the two parsers and the tools disagree about what a comment is becomes a gap |
| Rules inside `bun lint` | A comment can disable them |

The cost is that a string which looks like a directive is reported. The scan found none; such text can be split or moved to a test.

The checker judges each line on its own and never tracks comments or literals across lines. Three versions that tried to do so could each be led astray by a string or a regular expression, and then recorded too little. Two facts of the tools, checked on Bun 1.5.0, make it unnecessary:

- The linter honours a directive only at the start of its comment. A directive whose comment opens and closes on one line is therefore read completely; every other one is refused.
- The type checker covers the first line after the directive that is neither blank nor a `//` comment. A block comment in between ends the search.

### D4. What the content of a suppression is

The content holds everything the tool reads: the directive with all its rule names, and all the code it covers. Where that cannot be guaranteed, the directive is refused.

| Directive | Content |
|---|---|
| `oxlint-disable-line`, `eslint-disable-line` | The line that holds the comment, code included |
| `*-disable-next-line`, `@ts-ignore`, `@ts-expect-error`, Go `nolint` before code | From the line of the directive to the first later line that is neither blank nor starts with `//` |
| Go `nolint` after code | That line |
| Rust `#[expect]` or `#[rustfmt::skip]` on an item, also through `cfg_attr` | The attribute and the whole item, exactly as written, with CRLF read as LF. Collapsed white space would hide a line break that ends a `//` comment, and changes inside a string |

Refused, because the covered content has no end the checker can see or the directive names no rule:

- `oxlint-disable`, `eslint-disable` and `@ts-nocheck`, which cover the rest of a file.
- `prettier-ignore` (also its range form) and `svelte-ignore`, which cover the next node of the tree, however long it is.
- `*-disable-line`, `*-disable-next-line` and `nolint` without a rule name, or with the name `all`. A token that starts with `-` begins the reason, and only a token shaped like a rule name counts as one: in the linter, `--why`, `---` and `- why` all switch every rule off.
- `*-disable-line`, `*-disable-next-line` and `nolint` in a comment over several lines. The linter reads rule names from every line of it.
- A directive about later code whose comment does not stand alone on its line. The linter also applies a `*-disable-next-line` to code behind it on its own line, so that line and the next would both have to be judged. One accepted form is simpler and leaves no such case: a line that is exactly one comment, `// …`, `/* … */` or `<!-- … -->`. Go `nolint` follows the same rule; after code it counts only as a `//` comment.
- A directive whose covered line does not hold the whole statement or element. Otherwise the rest, on later lines, could change under the same approval. The owner decided this on 2026-12-26, after verify iteration 3.
- Rust inner attributes `#![…]`, which cover a module or a crate, and any attribute whose item brings in another file, through `mod x;` or `include!`, also inside an inline module: it covers that whole file.
- Rust `#[allow]`. The production Clippy run forbids it (`-F clippy::allow_attributes`), and `#[expect]` does the same job and reports itself once it is no longer needed. Dropping the Clippy flag would loosen a check only to permit the weaker form.

Whether a covered line is whole is judged from its text alone, and every doubt refuses it:

| Condition | Why |
|---|---|
| It ends in `;` or `,`, or is exactly `} catch {}` with an optional binding. In Go it ends in a word, a literal, a closing bracket or `,` | A line that ends in `}` or a name can go on with `.x`, `\| …` or `as …` |
| Every bracket it opens is closed on it, in the right order; for a line that ends in `,` also `<` and `>`. Closing brackets of earlier lines are fine | An open bracket goes on below |
| It holds no `/` and no backquote | They may start a comment, a regular expression or a template that hides a bracket |
| No quoted text holds a bracket, and every quote is closed | The same |

Whole means the smallest statement or element that ends on the line. What surrounds it may still change, such as a further declarator after `const a = raw as T,` or an `else` after the line: the silenced code itself cannot. A line that only closes earlier code, such as `});`, counts as whole: a linter directive silences only findings that start on the line.

For `*-disable-line` the covered line is the text outside the comment. An exception therefore has to be written as one short line, if needed by naming a part of the expression first.

Production code has none of these today. `.htm`, `.scss` and `.less` files are read like `.html` and `.css`. The legacy name `rustfmt_skip` and raw names such as `r#skip` count like `rustfmt::skip`. Markdown and YAML also honour `prettier-ignore`, but they are documents and configuration files, not production code. `#[rustfmt::skip]` is not named in #280; it is the Rust counterpart of `prettier-ignore` and costs one more word in the attribute check.

### D5. The strict level lists requirements, not a copy of the files

`lint/strict-level.json` holds what each configuration must at least contain. Comparison rules:

| Setting | Looser when |
|---|---|
| Lint rule in the level | Missing, not `error`, or its options differ. Options have no order of strictness, so a different option always counts |
| Lint rule outside the level | `off`, because it may be on through a category; or any options, because an option such as `varsIgnorePattern` can empty the rule. A new rule with options is added to the level as well |
| Lint plugins and categories | One from the level is missing or lowered |
| Lint and format `ignorePatterns`, `testFiles` | Every pattern |
| Lint override | It relaxes a rule, or holds anything except `files`, `excludeFiles` and `rules`, for a pattern that is not in `testFiles`. Its `excludeFiles` are part of the content |
| Unknown top-level lint key, such as `extends` | Always: its effect cannot be compared |
| `tsconfig` strict flags | Missing or different where the level requires them; a flag of the strict family or `noUncheckedSideEffectImports` set to `false`, `skipLibCheck` or `noCheck` set to `true`, in any `tsconfig*.json` outside test code |
| `tsconfig` `outDir`, `declarationDir` | Always: without an `exclude`, the compiler leaves that folder out of the check |
| `tsconfig*.json` that the level does not name | Always, and refused: the level must name it |
| `tsconfig` `exclude` | Every pattern |
| `tsconfig` `include`, `extends`, `contentMappers` | A required folder is missing, or the other two differ |
| `clippy.toml` | A required value differs, or a key the level does not know is present |
| `Cargo.toml` lint tables | A lint set to `allow` |

Rule names are compared without their plugin prefix, and every spelling present must be strict, because the linter lets the last one win.

A looser setting becomes a finding whose content is `<setting>: <value>`, for example `ignorePatterns: docs/**` or `rules.no-debugger: off`.

### D6. Extra configuration files

- A second configuration of `bun lint` or `bun fmt`, a `[lint]` section in `bunfig.toml` and a `prettier` key in a `package.json` are refused, as `repo-scaffold` already demands. The check moves from a repository test into the checker, because all of them take effect in `task lint` before any test runs.
- A tracked file that git ignores is refused, because both tools skip it. The answer comes from git itself (`git ls-files --cached --ignored --exclude-standard`).
- A production file whose name holds `.min.`, `-min.` or `_min.`, or whose extension is not in lower case, such as `a.TS`, is refused: `bun lint` skips it without a word, whatever the configuration says.
- Type-aware lint reads the nearest `tsconfig.json` or `jsconfig.json`, so `jsconfig*.json` is treated like `tsconfig*.json`.
- The names of all these configuration files are compared without regard to case, because the tools find `.OxlintRC.json` on a case-insensitive file system. A trial of 45 names, in the root and in a folder, found no further name that `bun lint` or `bun fmt` reads.
- `package.yaml` is refused: `bun fmt` reads its `prettier` key, and a Bun workspace has no use for the file.
- A component `<script>` with a `type` attribute, or with a `lang` other than `ts`, is refused: `bun fmt` skips such a block.
- In production Rust, `include!` and a `path` attribute that names anything but a production `.rs` file are refused: the checker would not read that code.
- `warningFilter` and `onwarn` in a Vite or Svelte configuration of `apps/web` are refused: both are code that hides Svelte warnings, so no level can be compared.
- An extra `clippy.toml`, `.clippy.toml`, `rustfmt.toml`, `.rustfmt.toml`, `.cargo/config.toml` or golangci configuration is a finding whose content is the text of the file, so a later edit drops the approval.

### D7. What counts as production

Production files are the files git tracks or would track with a source extension, minus:

- `settings.livespec.testFiles` in `.oxlintrc.json`, which stays the one list of test folders;
- the lint `ignorePatterns`;
- Go files named `*_test.go`, which the Go toolchain never builds into a program;
- for Rust, items and module files under `#[cfg(test)]`, as today.

The first two lists are findings themselves, so widening either one is caught.

The Rust reader gets two fixes from the comment on #280: a module that is also declared without `#[cfg(test)]`, in the same file or in another one, is production, and `union as T` in a list is not read as an item.

### D8. Order of work

The pre-commit hook runs `task lint`, so every commit must pass it. The kinds are built and tested as modules next to the old scripts. One last step rewrites the registry, switches the tasks and removes the old rule.

## Risks / Trade-offs

- [The strict level repeats the rule list of `.oxlintrc.json`, and a new rule must be added there too] → A repository test fails and names the rule that is missing.
- [The Svelte warning check reads only the Vite and Svelte configurations of `apps/web`; a filter imported from another file, or a flag in the `typecheck` script, passes it] → A repository test pins the script, and #279 adds the owner's review of rule changes.
- [`skipLibCheck` is also on for `apps/web`, through the `tsconfig` that SvelteKit generates] → The checker reads only files in the repository. The approved entry 28 names the root file; the generated value is recorded here so that it is known.
- [Rust: `#![warn(warnings)]` lowers `-D warnings` for a crate, and `#[cfg(not(clippy))]` hides an item from Clippy, `unwrap` included; the checker reports neither] → No such attribute exists in `crates/`. #431 takes them, as the owner decided.
- [A macro can produce `allow` or `expect` from a parameter, such as `#[$level(dead_code)]`; neither Clippy nor the checker reports it] → No such macro exists in `crates/`; tracked in #431.
- [Go `nolint` has no effect today, because the repository runs only `gofmt` and `go vet`] → It is checked because #280 asks for it, so that adding a Go linter later opens no gap.
- [An approved `#[expect]` on a long item must be approved again after every edit of that item] → Intended: it pushes the attribute onto the smallest item.
- [Parallel changes edit `.oxlintrc.json`, `Taskfile.yml`, `AGENTS.md` and the spec] → Rebase on `main` before the final check, as #275 asks.
