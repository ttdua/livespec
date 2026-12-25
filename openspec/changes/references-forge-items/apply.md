# Apply Receipt

**Change**: `references-forge-items`
**Iteration**: `2`
**Applied at**: `2026-12-25 09:50`
**Executor**: `subagent-driven-development` (implementer: `superspec.implementer`; reviews: `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.references-forge-items`
- **Worktree branch**: `references-forge-items`
- **Feature branch**: `change/references-forge-items` (created at the scaffold commit, because the session already stood on a worktree branch with the change's name)
- **Base branch**: `main` (merged up to `31b3a438`)

---

## Commits

- **Range**: `95a5937e..799e671e`
- **Count**: `30` on the branch itself, merges included

---

## Tasks

- **Completed**: `26 of 26` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`

---

## Contract deviations

- `watchedProjectForge` (internal): takes a `logger`, because a throwing callback must be logged and not dropped.
- `MAX_FORGE_ITEM_NUMBER` (`@livespec/references`, additive): one copy of the 9-digit limit. Approved by the parent session, not asked to the user.
- `distinctReferences` (`@livespec/requests`, additive): reaches the root entry because `request.ts` is exported whole. Approved by the parent session, not asked to the user.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `references-forge-items--task-1` | `95a5937e..df3f90b7` | PASS | `92bb927e` |
| 2 | `references-forge-items--task-2` | `95a5937e..699dbf6d` | PASS | `1a21655d` |
| 3 | `sequential` | `12ed3198..21dafe3f` | PASS after 1 fix round | — |
| 4 | `references-forge-items--task-4` | `95a5937e..567a6f70` | PASS | `62b47a71` |
| 5 | `sequential` | `7f4fc76f..293add60` | PASS | — |
| 6 | `sequential` | `a4d54705..c1a25f1b` | PASS after 1 fix round | — |
| 7 | `sequential` | `ba739674..05fce313` | PASS | — |
| 8 | `sequential` | `30027691..9b3d6562` | PASS after 1 fix round | — |
| Whole branch | `sequential` | `b16474c6..a31ddfac`, fixes `a31ddfac..0f9b1941` | PASS, fix wave approved | — |

---

## Validation at 0f9b1941 (later commits change only this change directory)

| Command | Result |
|---|---|
| `LIVESPEC_TEST_WORKERS=4 task check` | exit 0; unit tests 9830 pass, 4 skip, 0 fail |
| `task e2e -- --workers 1` (strict replay) | exit 0; technical 180/180, journeys 178/178 |

The GitHub contract cassette was recorded once against `ttdua/livespec-forge-sandbox` (21 branches, 12 issues, 12 pull requests, 2 squash merges).

---

## Rulings

1. An empty list of numbers answers no item without asking the forge, also for an unknown repository.
2. The outcome of a read is kept per number when the wait limit passes (design D5 and the plan were updated).
3. The page stops waiting for a refresh after 30 seconds, so a stalled request cannot stop all refreshing. Design D11 names it.
4. The missing timeout of the `gh` token command is not fixed here: it belongs to `forge-accounts`.
5. Chips from both pickers keep citing version 1, as the specs say.

## Open items

| Item | When |
|---|---|
| `gh` token command without a timeout: while it hangs, every forge call of the connection waits, until a restart | #404 |
| A chip just sent reads as `changed` for agents when the item changed before, because chips cite version 1 | #405 |
| `gitea/items.ts`: with several failures at once the last one gives the error code | Next change of `getItems` |
| Six files of the chat and references features still spell out the kinds `issue` and `pull-request` | When one of them is next touched |
| A message sent before the chat's first live value can leave an older chip of the same item behind until the next refresh | Accepted: corrects itself |
| `pull-request.checks-changed` has no publisher yet | `ship-and-merge` (#46) |

---

## Iteration 2: merge with `main`

- `main` was merged three times (`b99b0dbf`, `be01466a`, `f2e16abe`). Six files conflicted in the first merge; both sides were kept.
- The delta of `Domain event catalog` was rewritten from the new text on `main`, and `ui-timelines` › Timeline request budget got a delta: a dialog with forge chips sends one refresh.
- Warnings W1 to W3 and suggestions S2 and S3 of the first verification are fixed. A `superspec.task-reviewer` approved the merge; its one minor finding is fixed too.
- Fresh results are in `verify.md`.

---

## Next step

Finalize, at the code review gate.
