# Apply Receipt

**Change**: `production-exception-registry`
**Iteration**: `1`
**Applied at**: `2026-12-26 09:20`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, reviews `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.production-exception-registry`
- **Worktree branch**: `production-exception-registry`
- **Feature branch**: `change/production-exception-registry`
- **Base branch**: `main`

---

## Commits

- **Range**: `239f432a..86f713fb` (this receipt follows it)
- **Count**: `34`

---

## Tasks

- **Completed**: `26 of 26` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Validation

- `task check` on `0909eeed`, the last commit that changes code: exit 0; 12555 unit tests pass, 4 skipped, 0 fail. Later commits change only `openspec/`.
- Every acceptance criterion of #280 tried by hand with the checker on `73bac97e`: each violation is reported, the suppression in a test file is not.
- Final whole-branch review: two major findings, both fixed in `0909eeed`; the re-review passed.

---

## Contract deviations

- `lint/exceptions.json`: 32 entries instead of 28. #428 added four `no-empty` suppressions on `main` after planning; the owner confirmed their new form on 2026-12-26. The shape is unchanged.
- `productionModules`: `names` are `{ value, nested }` instead of strings. A nested name was resolved against the wrong folder, which skipped a production file.
- `parseConfig` and `isRecord`: exported from `exceptions/project.ts` and `exceptions/registry.ts`, shared by several modules.
- `testFileOf`: exported from `exceptions/rust.ts` for its tests.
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
| `#![warn(warnings)]` and `#[cfg(not(clippy))]` escape the Clippy run (verified) | None exists in `crates/`; tracked in #431, as the owner decided | #431 |
| A `pub async unsafe fn` with a const block in its header is covered too short | Contrived input | With #431 |
| `checkJs: false` in `apps/web` is not reported | No JavaScript file there | The first one |
| Go `nolint` above a declaration covers its first line | No Go linter runs | One is added |
| A Svelte warning filter in an imported helper is not seen | Known limit in `design.md`; #279 adds the owner's review | None |
| Submodule folders are listed as files; a root inside another repository reads the outer one | The repository has no submodule, the task runs at the root | A submodule is added |
| `Project.root` is unread, `isRecord` and `strayConfigFindings` sit in modules named for other things, repository tests repeat registry entries | Clean-up without effect on behaviour | #284 adds the next kind |

---

## Next step

Run `/opsx-verify`.
