# Apply Receipt

**Change**: `shaping-review-requests`
**Iteration**: `2`
**Applied at**: `2026-12-24 09:48`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, reviewer `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.shaping-review-requests`
- **Worktree branch**: `shaping-review-requests`
- **Feature branch**: `change/shaping-review-requests`
- **Base branch**: `main`

---

## Commits

- **Range**: `84030864..37d11e9a`, receipts of iteration 1 included, followed by the commit of this receipt
- **Count**: `19`

---

## Tasks

- **Completed**: `21 of 21` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`

---

## Contract deviations

No public contract changed its shape. Internal changes, also recorded in plan.md:

- `RequestUnit`: declared in `server/ports.ts` and re-exported from `server/deps.ts`, because `ReviewedShapings` names it and `deps.ts` imports `ports.ts`. Same shape and same package export.
- `ShapingsDepsToken`: exported from `wire-shapings.ts`, so that the user answers can take the Shapings deps.
- `requestUnitDepsOf`: moved to `composition/request-unit-deps.ts` to avoid a module cycle. Same signature.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | `84030864..e1064f8e` | PASS | none |
| 2 | `shaping-review-requests--task-2` | `93f491db..a8391a0e` | PASS | `9713e75c` |
| 3 | `shaping-review-requests--task-3` | `93f491db..6d3dc66c` | PASS | `b73bf0d6` |
| 4 | sequential | `febfe117..b1d43467` | PASS | none |
| 5 | sequential | `dc794c9c..ad7140c1` | PASS | none |
| 6 | sequential | `12e3e530..58f15378` | PASS, with one docs fix wave | none |

Iteration 2 (sequential, `37483272..37d11e9a`): the import guard of the `review` entry now scans every module, which closes W1 of the first `verify.md`. Review: CHANGES_REQUESTED on the first fix, PASS after the second.

Whole-branch review of `84030864..49bb17e4`: PASS, no blocker or major finding. The docs fix wave and iteration 2 came later and were reviewed on their own: PASS.

---

## Validation

`task check` ran again at `37d11e9a` with the same counts. The e2e suites ran at `a4d0c23e`; only a repository test changed after it.

- `task check`: exit 0 (bun 8896 pass, 4 skip, 0 fail; cargo 268 pass; go and web build pass)
- `task e2e:playwright`: 173 passed
- `task e2e:journeys:replay`: 176 passed, no stale entry, nothing recorded
- Not run: `task test:os` (pre-push hook)

---

## Findings not fixed

None blocks this change. The owner approved an issue for each one that needs its own change.

| Finding | Decision |
|---|---|
| The requests service can still open, revise or withdraw a Shaping review on its own, which would leave the Shaping in review without an open request. No caller does this. | Fix before #53 adds callers. It changes a public contract and the spec, tracked in #343. |
| Notes written with an approval stay on the request and do not reach the created changes. | Decide before or with #53, which shows the notes field: #344. |
| The Shaping agent's core skill does not say what to do on `Changes requested`. The Input carries the notes, so the agent can act. | #344. |
| The consequence text of Approve reads "Shaping review passes" and does not say that changes are created. | With #53. |
| `answered` and `answeredMs` in usage now mean "closed"; JSDoc says so. | Rename when the usage metrics are next changed. |
| A closed Shaping's questions stay open. | #238, listed in `30-platform.md` §7. |

---

## Next step

Run `/opsx-verify`
