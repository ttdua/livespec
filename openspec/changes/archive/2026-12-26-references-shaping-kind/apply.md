# Apply Receipt

**Change**: `references-shaping-kind`
**Iteration**: `1`
**Applied at**: `2026-12-25T20:30:30Z`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`; task and whole-branch reviews `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.references-shaping-kind`
- **Worktree branch**: `references-shaping-kind`
- **Feature branch**: `change/references-shaping-kind` (created at the scaffold commit `3895a981`, because the session already ran in a worktree on the change-named branch)
- **Base branch**: `main` (branched from `6be12917`; `origin/main` is now at `f0716a9a`, not merged here)

---

## Commits

- **Range**: `3895a981..25c7dc57` (this receipt follows it)
- **Count**: `12`, three lane merges included
- Final whole-branch review of `6be12917..25c7dc57`: PASS, no Critical or Important finding.

---

## Tasks

- **Completed**: `12 of 12` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`

---

## Contract deviations

none

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `references-shaping-kind--task-1` | `3895a981..203981ff` | PASS | `e83df3a3` |
| 2 | `references-shaping-kind--task-2` | `3895a981..8432d936` | PASS; its minor (read order not pinned by a test) closed in 2 fix rounds | `a7b70ba2` |
| 3 | `references-shaping-kind--task-3` | `3895a981..8be19dd2` | PASS | `1ce82034` |
| 4 | `sequential` | `82285b6a..1c8c62a9` | INCOMPLETE for missing build evidence only; closed by the parent, see Rulings | none |

---

## Evidence

- The version bug was reproduced: before the fix both prefill journeys failed with `shaping Rate limits active changed` and `change per-ip-cap phase define changed`.
- `task check` exit 0: 12209 unit tests pass, 4 opt-in smoke tests skipped, 0 fail; lint, Rust, Go and build pass. `task e2e` exit 0: technical 257/257, journeys 274/274.
- Both ran on the tree of `1c8c62a9` before it was committed; `task check` also ran before its two recordings were added. `tests/repo` ran again on the commit: 704 pass.
- Not run: `task test:os` (the pre-push hook runs it).

---

## Rulings

- No model was passed to the agents, against the advice of the executor skill: `/opsx-apply` and the user configuration decide models.
- Five tests hit their 5 s limit in a run at load 60 (`web-typecheck`, four cases of `shipping-real-git`). The base commit failed the same five at that load, and they passed here with a longer diagnostic limit, so they count as the load class of #272. The later `task check` passed all of them.
- The review of Task 4 asked for proof of the build step. The parent ran a forced `task build:web` and `task lint`, both exit 0, and closed it without another review.

---

## Findings not fixed here

| Finding | Why not here | When |
|---|---|---|
| A failed redirect search may stay cached, so the same text can read `Search unavailable` without a new request; read in the code, not reproduced | The spec asks only for the message, and another text searches again | No issue yet; proposed as `failed-search-retry`, for the redirect menu and the `@` picker |
| The two search steps of `RedirectMenu.svelte` are near duplicates | Two uses do not justify an abstraction | When a third search step comes; note in the same proposed issue |
| The journeys "Choose a Shaping" and "Choose a request" would pass if the picker inserted plain text | Inserting a chip does not depend on the kind | Next change of the picker: assert `[data-raw]`; proposed as a part of #322 |
| The menu also reads `No open …` while the related read has not arrived | Same cause as the failed read | #432; proposed to name this case there |
| Four recordings ended in `APP_UNREACHABLE` at load 76 to 110; one log also held `500 GET /`, cause not established | Not caused by this diff; later runs passed | Proposed as a note in #272 |

---

## Next step

Run `/opsx-verify`. `origin/main` has moved: #428 touches `use-composer.svelte.ts`, `chat.remote.ts` and the orchestrator's redirect. A trial merge has no conflict; the full checks have to run again after the merge.
