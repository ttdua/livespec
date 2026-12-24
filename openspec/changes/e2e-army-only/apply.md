# Apply Receipt

**Change**: `e2e-army-only`
**Iteration**: `1`
**Applied at**: `2026-12-24 13:06`
**Executor**: `subagent-driven-development`

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.e2e-army-only`
- **Worktree branch**: `e2e-army-only`
- **Feature branch**: `issue-326`
- **Base branch**: `main`

---

## Commits

- **Range**: `2a87142f..23557633`
- **Count**: `69` (includes two merges of `main`: `c46fa21d`, `b5450c9c`)

---

## Tasks

- **Completed**: `34 of 34` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Evidence

| Check | Commit | Result |
|---|---|---|
| `task check` from a clean state | `25942071` | exit 0, 8849 unit tests |
| `task e2e`, no model | `25942071` | technical 170/170, journeys 176/176 |
| Both groups at once; two worktrees at once | `25942071` | all pass |
| #326: `TMPDIR` after a pass, after `kill -9`, with a missing browser | `25942071` | empty |
| `e2e.yml` run 51519268902 | `b5450c9c` | technical 168/170: hover styles were off on the runner |
| `e2e.yml` run 51522164685, after the fix | `5f4c1bf4` | technical 170/170 (485 s), journeys 176/176 (305 s), `e2e-ok` green |
| `tests/repo`, lint, one check through a no-hover browser | `23557633` | 650 pass, clean, 12/12 |

`23557633` changes the order of two browser arguments, one test and one line of design.md. It is not pushed, and `e2e.yml` has not run on it.

---

## Contract deviations

No `public` contract changed. Internal ones, each with its reason in plan.md or design.md:

- `appOptions`: also passes `--bypass-lock`. Vite refuses a second dev server for the same project, and both groups must run side by side.
- `build:web`: runs with `TMPDIR=.task/tmp`, emptied first. The build left Node's compile cache in the system temp folder.
- `openPage` in `e2e/pending.ts`: shared by both groups, although the design listed shared helpers as a non-goal. `navigate` resolves before hydration, and one repository test keeps the placeholder pattern in step with the app.
- Determinism guard R11 and its scenario in the `test-determinism` delta: journeys open pages only through `openPage`, and `reload` is covered too. Approved by the owner on 2026-12-24.
- `app-fixture.ts`: split into `remote-bridge.ts` and one seed module per feature. One file held every feature.
- `finishedBodies`: returns `{ bodies, skipped, pending, failed }`, so a check cannot miss a response unnoticed.
- `untilQuiet`: accepts an async reader and a window. It replaces two copies of the loop.
- `parseNativeActions`, `judgedAgentCalls`, `hardcodedOrigins`, `placeholderTexts`: new pure scans, so the guards are testable.
- `e2e/chrome-headless.ts`: tells the browser that it has a mouse. A CI runner has none, so hover styles stayed off.
- Seed function lists in the `user-journeys` delta: now equal to what the repository test already allowed.
- "Leaving the project screen hands back at once": leaves to `/` with browser Back instead of `/settings`, so the agent performs the step.
- `04-change-briefs.md`: edited by hand, because its generator cannot run (issue draft 4).

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | `2a87142f..cc7be3f7` | pass after 1 fix round | n/a |
| 2 | sequential | `59868cca..bbcfb7c6` | pass after 2 fix rounds | n/a |
| 3 | sequential | `461566d3..c60dd3d3` | pass after 1 fix round | n/a |
| 4 | sequential | `856b50d8..a07e80ef` | pass, 4 minors fixed in task 5 | n/a |
| 5 | sequential | `79e66a7f..fca9e07d` | pass after 1 fix round, 1 minor fixed in task 6 | n/a |
| 6 | sequential | `4db8bb80..5a3b95b4` | pass after 1 fix round | n/a |
| 7 | sequential | `892de00e..52c67c1d` | pass after 1 fix round | n/a |
| 8 | sequential | `c46fa21d..813402ed` | pass after 1 fix round | n/a |
| 9 | sequential | verification only | covered by the final review | n/a |
| Final review | sequential | `7eec0e3a..c2e3db72` | 3 Important, 8 Minor; fixed in `2dfe9fac..a82eafb1` and by the CI run | n/a |
| CI fix | sequential | `b5450c9c..23557633` | pass | n/a |

---

## Open points for the owner

- Nine issue drafts in `issue-drafts.md`; none is created yet.
- Commits before `dffcdc40` hold a shortened local path in two recordings, as `main` already does. A squash merge keeps it out of `main`.

---

## Next step

Run `/opsx-verify`.
