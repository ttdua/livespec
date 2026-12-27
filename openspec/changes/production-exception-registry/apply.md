# Apply Receipt

**Change**: `production-exception-registry`
**Iteration**: `6`
**Applied at**: `2026-12-27 18:20`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, reviews `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.production-exception-registry`
- **Worktree branch**: `production-exception-registry`
- **Feature branch**: `change/production-exception-registry`
- **Base branch**: `main`

---

## Commits

- **Range**: `239f432a..4f2ed210` (this receipt follows it)
- **Count**: `79` commits of this change, without those that came from `main`
- **Iteration 2**: `13243c37..64dcea32`; it ends with a merge of `main` at `f36d7e3d`, without conflicts
- **Iteration 3**: `5fe5f735..9be7d42b`
- **Iteration 4**: `05aa858e..ce2d747b`
- **Iteration 5**: `b7d3f4d9..8cd22870`
- **Iteration 6**: `11e4a3bc..4f2ed210`; it holds a merge of `main` at `eea190bb`, without conflicts

---

## Tasks

- **Completed**: `26 of 26` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Validation

- `task check` on `4f2ed210`, after the merge of `main`: exit 0; 13179 unit tests pass, 4 skipped, 0 fail; 268 Rust tests pass. An earlier run started while an implementer was still editing files; its three failures do not count.
- Every acceptance criterion of #280 tried by hand with the checker on `73bac97e`; tests in `check.test.ts` cover each.
- Whole-branch review in iteration 1; a review with re-review in iterations 2 to 5, a review in iteration 6. The parent read the diff of the last clean-up (`f9d1a2e5`, `4f2ed210`), which no reviewer saw.

---

## Iteration 6

The loop allows five iterations. The owner allowed this one more on 2026-12-27, with the rule that a rare gap which the repository does not have goes to an issue afterwards.

| Issue of `verify.md` | Result |
|---|---|
| C1 | `5c4c9ba8`: the content of a Rust attribute is the item exactly as written, CRLF read as LF |
| C2 | `6ae915cd`: `jsconfig*.json` is treated like `tsconfig*.json` |
| W1 | `6ae915cd`: configuration names count in any letter case. A trial of 45 names found no further one that `bun lint` or `bun fmt` reads |
| W2 | `6ae915cd`: `package.yaml` is refused |
| W3 | `5c4c9ba8`: any `include!`, and a `path` to anything but a production `.rs` file, is refused |
| W4 | `6ae915cd`: a component script block with a `type` attribute or a `lang` other than `ts` is refused |
| W5 | #439 |
| S1 | `6ae915cd`: `-->` counts as a comment opener |

`f9d1a2e5` and `4f2ed210` only share helpers and correct comments.

---

## Iteration 5

C1 was the fourth form of one defect: an approved entry that could be widened. Instead of closing one more case, a directive about later code is now accepted in a single form, alone on its line. The owner chose this.

| Issue of `verify.md` | Result |
|---|---|
| C1 | `5f9768d2`: `*-disable-next-line`, `@ts-ignore` and `@ts-expect-error` are refused unless their comment stands alone on its line. `0906801c`: Go `nolint` follows the same rule |
| W1 | #439 |
| S1, S2 | `5f9768d2` |
| S3 | `whole-line.ts` is listed under "Contract deviations" |

Trials with `bun lint`: the implementer placed directives at every row of 21 programs, 2664 files; 64 were silenced and approvable, and none of the 248 rows outside their content belonged to the flagged statement. The parent repeated its own sweep of 348 files: 116 silenced, none approvable. Both cover `.ts` only.

---

## Iteration 4

The verify of iteration 3 passed with warnings. The owner chose the strict reading of its W1: an approval covers a whole statement.

| Issue of `verify.md` | Result |
|---|---|
| W1 | `f962824d`, `ce2d747b`: a directive is refused unless its covered line holds the whole statement or element, judged from the text of the line; every doubt refuses |
| W2 | `f962824d`: a production file name with `.min.`, `-min.` or `_min.` is refused |
| W3 | `f962824d`: `excludeFiles` is part of the content of an override |
| W4 | #439 |
| S1 | `f962824d`: `noUncheckedSideEffectImports: false` is reported. Leaving it out is not looser: TypeScript 7.1 turns it on by default, checked with `bun check` |
| S2 | Deferred, see below |
| S3 | #431 |
| S4 | Kept: it only asks for approval more often |

A trial with TypeScript's parser found no line that counts as whole while its statement goes on, except the surrounding code that D4 names. `ce2d747b` changes no result: 200000 generated sources, 0 differences.

---

## Iteration 3

**Root cause of C1 and W1:** the content of a finding did not hold everything the tool reads, so an approved entry could be widened. Review then found the same defect in a third form: the reader followed comments and literals across lines, and a regular expression could lead it astray. That tracking is gone; each line is judged on its own, and a directive that does not fit is refused.

| Issue of `verify.md` | Result |
|---|---|
| C1 | `28f76b70`, `148dcf5e`: a linter directive must open and close its comment on one line, both forms |
| W1 | `3a11e328`: an attribute whose item brings in another file is refused, `include!` and nested `mod x;` included |
| W2 | `3a11e328` |
| W3 | #431 corrected; limit recorded in `design.md` |
| W4, W5, S1 | `28f76b70` |
| W6 | #439 |
| S2 | `28f76b70` |

Trials against the real tools after `148dcf5e`: 27063 generated files with `bun lint` and 4665 with `bun check` by the implementer, and 912 parsable ones by the parent. No directive that silences more than its content shows can be approved.

---

## Iteration 2

| Issue of `verify.md` | Cause | Result |
|---|---|---|
| C1 | Any text after a directive counted as a rule name | `700c43e1`: only tokens shaped like a rule name count, and one that starts with `-` begins the reason. 23 forms compared with `bun lint` for each tool: none that silences every rule can be approved |
| C2 | Machine load; the code had not changed | `task check` passes on `b65c71bd` and on `64dcea32` |
| W1 | The reader did not know string literals | `700c43e1`, `b65c71bd`, `92eeb20d`. 888,880 generated inputs on `b65c71bd` and 496,128 on `92eeb20d`: no shortened content misses the covered code |
| W2 | No test since the scenario was written | Map in `plan.md` corrected; #439 tracks the test |
| S1, S2, S3 | Wording of design and spec | `26c781fa` |
| S4, S5 | Wording of `AGENTS.md`; missing test | `700c43e1`, `92eeb20d` |

The implementer session ended with an error in the fix round. The owner agreed to a fresh implementer, which finished and committed the work.

---

## Contract deviations

- `lint/exceptions.json`: 32 entries instead of 28. #428 added four `no-empty` suppressions on `main` after planning; the owner confirmed their new form on 2026-12-26. The shape is unchanged.
- `productionModules`: `names` are `{ value, nested }` instead of strings. A nested name was resolved against the wrong folder, which skipped a production file.
- `parseConfig` and `isRecord`: exported from `exceptions/project.ts` and `exceptions/registry.ts`, shared by several modules.
- `testFileOf`: exported from `exceptions/rust.ts` for its tests.
- `exceptions/whole-line.ts`: new internal module with `isWholeLine(line: string, go: boolean): boolean` and `SEPARATOR`; not planned, added in iteration 4.
- `SOURCE_EXTENSIONS` and `nameOf`: exported from `exceptions/project.ts`; `lineOf` from `exceptions/registry.ts`.
- `exceptions/component-script.ts`: new internal module with `componentScriptFindings(project: Project): readonly Finding[]`, added in iteration 6.
- `sourceReferences` in `rust-attributes.ts`: new, reads `include!` and `path` attributes. `LintAttribute.item` is the text as written, not with white space collapsed as planned.
- `.oxlintrc.json`: the override names `./e2e.config.ts`, because `bun lint` matches a pattern without a slash at any depth.
- Stricter than the approved spec, now written into it: a `tsconfig*.json` that the strict level does not name is refused, and the Svelte warning filter is looked for in every Vite and Svelte configuration of `apps/web`.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | `sequential` | `e1dab60c..1aacd390` | CHANGES_REQUESTED, closed by ruling (old comments belong to #285 and #286) | none |
| Task 2 | `sequential` | `46251809..9812c991` | CHANGES_REQUESTED, closed by ruling (entry index handled in Task 7) | none |
| Task 3 | `production-exception-registry--task-3` | `2b4e62d1..ba2c24c9` | PASS after 3 fix rounds | `7c5e901e` |
| Task 4 | `production-exception-registry--task-4` | `2b4e62d1..67a49bac` | PASS after 3 fix rounds | `499a09f2` |
| Task 5 | `production-exception-registry--task-5` | `2b4e62d1..34cd98b0` | CHANGES_REQUESTED after 2 fix rounds, closed by ruling (the override changes in Task 7) | `97307a0c` |
| Task 6 | `production-exception-registry--task-6` | `8b9a9bdd..8c584400` | PASS after 1 fix round | `bfede2d4` |
| Task 7 | `sequential` | `742e7033..1a4a07bb` | CHANGES_REQUESTED, fixed in 1 round and confirmed by the final review | none |

The first implementer of Task 4 ended with an error in fix round 2. The owner agreed to a fresh implementer from the last good commit.

---

## Deferred findings

| Finding | Why it stays | Trigger |
|---|---|---|
| `Lefthook hooks run` in `packages/repo-git` can hit 30 s on a busy machine | Not part of this change | #449 |
| `include!` under another name, and a `path =` inside a `cfg_attr` that is no module path | Absent from `crates/` | #431 |
| What surrounds a whole line may change under its approval, such as an `else` below it | Limit of D4: the silenced code itself is on the line | A real case shows harm |
| `prettier-ignore` in `.pcss`, `.postcss`, `.wxss`, `.xhtml`, `.mjml` and `.vue` is not read | No such file is tracked | The first one |
| A plain word after a rule name, as in `no-console because`, counts as a rule name | The directive still names its rule, and the entry holds the whole line | None |
| No test for "Lint result does not depend on an earlier typecheck" | Older than this change | #439 |
| `#![warn(warnings)]` and `#[cfg(not(clippy))]` escape the Clippy run (verified) | None exists in `crates/`; tracked in #431, as the owner decided | #431 |
| A `pub async unsafe fn` with a const block in its header is covered too short | Contrived input | With #431 |
| `checkJs: false` in `apps/web` is not reported | No JavaScript file there | The first one |
| Go `nolint` above a declaration: the content holds its first line, golangci-lint may cover all of it | No Go linter runs | One is added |
| A Svelte warning filter in an imported helper is not seen | Known limit in `design.md`; #279 adds the owner's review | None |
| Submodule folders are listed as files; a root inside another repository reads the outer one | The repository has no submodule, the task runs at the root | A submodule is added |
| `Project.root` is unread, `isRecord` and `strayConfigFindings` sit in modules named for other things, repository tests repeat registry entries | Clean-up without effect on behaviour | #284 adds the next kind |

---

## Next step

Run `/opsx-verify`.
