# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `project-delete`
**Iteration**: `3`
**Applied at**: `2026-12-15 15:05` (UTC)
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task and final reviews `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.project-delete`
- **Worktree branch**: `project-delete`
- **Feature branch**: `change/project-delete`
- **Base branch**: `main`

---

## Commits

- **Range**: `4201f33f..45cf3675`. The earlier receipts (`d42defbd`, `67512efa`, `e6c32989`) are inside the range, and this receipt is committed on top of it.
- **Count**: `16`
  - `daf7e8b4` feat(settings): add project delete use case and holders token
  - `9bdd1f4e` docs(openspec): tick project-delete task group 1
  - `211e05de` feat(settings): delete a project from the maintenance section
  - `d162a27d` docs(openspec): tick project-delete task group 2
  - `12c705e1` test(journeys): project delete journeys with recorded cache
  - `0bcc4e70` docs(openspec): tick project-delete task group 3
  - `d6c55535` fix(settings): keep focus and describe the disabled delete button (final-review fix wave)
  - `d42defbd` docs(openspec): add project-delete apply receipt
  - `980d6541` docs(openspec): revise project-delete refresh and refusal behaviour after final review
  - `7b773655` fix(settings): close the delete confirmation after a refusal and refresh the list when the project is gone
  - `f391fb47` test(settings): tighten project delete tests
  - `99ea6553` test(settings): prove the list refresh when the project is already gone
  - `67512efa` docs(openspec): update project-delete apply receipt after follow-up fixes
  - `e6c32989` docs(openspec): add project-delete verify receipt (iteration 2, PASS_WITH_WARNINGS)
  - `99b22d77` docs(openspec): describe the already-deleted scenario as two tabs
  - `45cf3675` fix(settings): focus the held reason after a refused delete

---

## Tasks

- **Completed**: `10 of 10` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `deleteProject` (remote form, public): the `project-not-found` branch now also runs `void getProjects().refresh()` before `redirect(303, "/")`, so a second tab does not keep a stale list. The user approved this after the final review. The plan Contracts row and design Decision 4 were updated in `980d6541`.

- `useProjectDelete` (internal): the signature is now `useProjectDelete(onRefused: () => void): { form, enhanced }`, where it was `(): { form }`. The change lets the confirmation close after a server refusal (the user-approved follow-up, `7b773655`). The plan Contracts row was updated after verify iteration 3.
- `useDeleteConfirmation` (internal, new): the final-review fix wave (`d6c55535`) added this hook to hold the confirmation and focus state. Iteration 3 (`45cf3675`) gave it `held: () => boolean`. It is now listed in the plan Contracts.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | sequential | `4201f33f..daf7e8b4` | spec ✅, quality approved | n/a (sequential) |
| Task 2 | sequential | `9bdd1f4e..211e05de` | spec ✅, quality approved | n/a (sequential) |
| Task 3 | sequential | `d162a27d..12c705e1` | spec ✅, quality approved | n/a (sequential) |
| Final fix wave | sequential | `0bcc4e70..d6c55535` | scoped re-review: fixed | n/a (sequential) |
| Follow-up (user-approved) | sequential | `980d6541..99ea6553` | spec ✅, approved | n/a (sequential) |
| Iteration 3 (verify warnings) | sequential | `e6c32989..45cf3675` | spec ✅, approved | n/a (sequential) |

Final whole-branch review over `4201f33f..0bcc4e70`: ready to merge, with 0 Critical and 0 Important findings.

Rulings made during apply:
- Fixed final minors 2 (keyboard focus) and 3 (`aria-describedby` on the disabled button), because accessibility is not minimised.
- Follow-up, approved by the user after apply:
  - The confirmation now closes after a server refusal, through the form's `enhance` result. Holders still do not reset `confirming`.
  - The `project-not-found` branch refreshes `getProjects()`. "Already deleted project" now asserts that no extra `getProjects` request is made, and a mutation check showed it fails without the refresh.
  - The tests are tighter: the data-kept test uses a closed (abandoned) change, the delete test asserts exactly one `project.removed`, and the journey region checks assert `toBeVisible`.
- Iteration 3, approved by the user after verify iteration 2 (`PASS_WITH_WARNINGS`):
  - The spec scenario "Already deleted project" now describes two tabs, which is what the e2e test does. It no longer names `ProjectService.remove` (`99b22d77`). The "one event" half stays covered by `delete-project.test.ts` "deleting twice publishes one event".
  - After a refusal on a held project, focus moves to the `PROJECT_HELD` paragraph (`tabindex="-1"`) instead of falling to `body` (`45cf3675`). The new `toBeFocused` assertion in "Server refuses a held project" failed first.
- Tracked outside this change: a holder can appear between the holder check and the removal, the same gap the workflow pack guard has. See ttdua/livespec#216.

Validation, re-run by the parent at `45cf3675`:
- `bun run check`: exit 0, 6141 pass.
- `bun run test:e2e -- tests/e2e/settings.e2e.ts`: 10 passed.
- `bun run test:journeys:replay`: 124 passed, with no REPLAY_STALE.
- Mutation checks: removing `getProjects().refresh()` makes "List refreshed in the same request" fail, and removing it from the not-found branch makes "Already deleted project" fail.

---

## Next step

Run `/opsx-verify`.
