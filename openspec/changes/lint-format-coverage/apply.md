# Apply Receipt

**Change**: `lint-format-coverage`
**Iteration**: `1`
**Applied at**: `2026-12-23 14:20`
**Executor**: `subagent-driven-development` (`superspec.implementer`, `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.lint-format-coverage`
- **Worktree branch**: `lint-format-coverage`
- **Feature branch**: `change/lint-format-coverage`
- **Base branch**: `main`

---

## Commits

- **Range**: `63c7fd2b..5a347888` (this receipt follows it)
- **Count**: `10`

---

## Tasks

- **Completed**: `16 of 16` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `clippy.toml`: new and internal, not in the approved plan. By default Clippy allows `unwrap` and `expect` in constant expressions, so both `allow-…-in-consts` keys are set to `false`. Found by the whole-branch review; plan.md, design.md and the spec were updated.
- `testModules`: leaves out a `#[cfg(test)]` module that has a `path` attribute or is declared inside a block. Taking its name could exempt a production file (Task 2 review). Recorded after verify, warning W1.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | sequential | `63c7fd2b..1d997254` | approved | none |
| Task 2 | sequential | `0b633a94..31d7b668` | approved after 1 fix round | none |
| Task 3 | sequential | `651367b9..28468279` | approved | none |
| Whole branch | sequential | `63c7fd2b..3ae5d864` | 1 Important, 6 Minor | none |
| Final fix wave | sequential | `c35604e7..5a347888` | approved | none |

---

## Evidence

- `task check` exit 0 at `5a347888`: 8152 unit tests pass, 0 fail (reported by the implementer).
- `task e2e` exit 0 at `3ae5d864`: Playwright, then 175 journeys replayed from the unchanged cache. The fix wave after it touched one Rust file, tests and configuration, no web code.
- The formatting commit `28468279` was reproduced exactly by running `bun fmt` on its parent commit.

## Rulings, confirmed by the owner after verify

- Only files that Bun was shown to read are refused as stray configuration; `.eslintrc*` and `eslint.config.*` are not. If wrong: one list and one spec sentence.
- `.editorconfig` stays allowed, because it changes style but skips no file. If wrong: one name in a list and one spec sentence.
- `Option::unwrap` passed as a value is not refused, since Clippy does not see it; none exists. If wrong: a `disallowed-methods` list in `clippy.toml`.

## Left for #280

- A Rust file declared under both `#[cfg(not(test))]` and `#[cfg(test)]` is taken for test code.
- `union as T` in a `#[cfg(test)]` list element is read as an item.
- A second `clippy.toml` or `.clippy.toml` could loosen the rules for constant expressions.

## Incident

The Task 1 implementer committed on the feature branch instead of the worktree branch. The commit was moved unchanged by fast-forward and the unpushed feature branch was set back to `63c7fd2b`.

---

## Next step

Run `/opsx-verify`.
