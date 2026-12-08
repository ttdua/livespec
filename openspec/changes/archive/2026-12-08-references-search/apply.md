# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `references-search`
**Iteration**: `1`
**Applied at**: `2026-12-08 01:42` (UTC)
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`; final whole-branch review by `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.references-search`
- **Worktree branch**: `references-search`
- **Feature branch**: `change/references-search`
- **Base branch**: `main`

---

## Commits

- **Range**: `c403f12..f2045e4` (receipt commit follows)
- **Count**: `16`

---

## Tasks

- **Completed**: `19 of 19` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

Gate evidence: `bun run check` in the worktree at `f2045e4` exits 0 (typecheck, oxlint, oxfmt check, 1279 pass / 0 fail across 162 files, web build).

---

## Contract deviations

none. Internal additions that do not change the plan's contract shapes: `domain/words.ts` (`splitWords`, not exported from the root entry), `server/ranking.ts` helpers as planned, a local `recordingTracer` test helper (accepted duplication).

Rulings made during apply (no contract change):
- Reviewer minor "references guard lacks `process.env`/`@livespec/di` checks" not added: the repo-wide guards `tests/repo/config-env.test.ts` and `tests/repo/di-guard.test.ts` already cover `packages/*`. Cost if wrong: none.
- Final-review minor applied: terms shorter than 3 characters match word prefixes only (no substring containment), the stricter reading of "Kind prefixes and short queries". Cost if wrong: `u:ap` no longer finds `Per-IP cap`; one-line revert in `ranking.ts`.

Deferred (follow-up debt, kept by the final review):
- `store/item-index.ts` imports the type `IndexedItem` from `server/item-source.ts` (type-only store→server dependency, plan layout). Fix: move `IndexedItem`/`IndexOp` to `domain/`.
- `formatReference` trusts its input (does not re-validate id rules); `parseReference` enforces them.
- Search loads all titles of a project and kind (design D5); revisit on profiling.
- `compose.ts` passes no `referenceSources`: owning changes add their sources.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | `c403f12..1e2102a` | approved (3 minors fixed) | n/a (sequential) |
| 2 | sequential | `e88c1c7..22b54e0` | approved after 1 fix round | n/a (sequential) |
| 3 | sequential | `dc7f8d3..f12c2d3` | approved (2 minors fixed) | n/a (sequential) |
| 4 | sequential | `312cac3..0450bb2` | approved after 1 fix round | n/a (sequential) |
| 5 | sequential | `c58ba8e..f969158` | approved (controller typed the test fixture) | n/a (sequential) |
| final | sequential | `c403f12..264908a` + fix `264908a..f2045e4` | ready with fixes → fix wave re-review approved | n/a |

---

## Next step

Run `/opsx-verify`.
