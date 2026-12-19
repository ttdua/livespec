# Apply Receipt

**Change**: `deterministic-ordering-and-tests`
**Iteration**: `2`
**Applied at**: `2026-12-19 19:58`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`; final whole-branch review by `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.deterministic-ordering-and-tests`
- **Worktree branch**: `deterministic-ordering-and-tests`
- **Feature branch**: `flaky-fix-core`
- **Base branch**: `main`

---

## Commits

- **Range**: `60e69072..f8b87ec5` (the receipt commit follows)
- **Count**: `41` before the receipt commit, lane merges included

---

## Tasks

- **Completed**: `26 of 26` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `followsArrival`: was `(before: ScrollMetrics, newestId, followedId)` measured in `$effect.pre`; on Svelte 5.60.2 the `{#each}` block of `ChatMain.svelte` updates before that pre-effect, so the capture already included the new row (Task 2 STOP). Ruled with the user: anchor on the previous newest message, `(anchor, viewport, newestId, followedId)`; an empty chat (`followedId` undefined) follows its first message; a missing anchor row does not follow. design.md D4, the Contracts row and the ui-chat delta spec (new scenario "First message of an empty chat follows") are updated.
- `FixtureClock`: gains an optional `base: () => number = Date.now` so its unit tests use a fake base instead of wall-clock tolerances; `reset()` removed as dead code (only its own test used it; the fixture reset must never move time backwards).
- `R1 allow-list`: keyed on file + trimmed line + count, each with a reason; adds `packages/mcp-library/test/fixtures/silent-server.ts` (keep-alive, same pattern as the model-pools fixture), `yieldTurns` in `packages/contracts/src/testing/agent-session.ts`, and `tests/support/web-binary.ts` (deadline-bounded poll) after R1 was widened to `tests/support/**`.
- `timeoutOverrides` (R4): counts `timeout:` only inside a test call's options object, evaluates constant sums, and accepts expression-bodied test arrows; the baseline gains one pre-existing entry (`tests/web/live/idle-stream.test.ts` `setDefaultTimeout(IDLE_MS + 120_000)`).
- R5: also flags `setTimeout(` and `Bun.sleep(` in e2e and journey specs; `tests/e2e/projects.e2e.ts` and `tests/e2e/binary.e2e.ts` moved off raw timers (`page.close()` ends stream reads; `expect.poll`).
- Fake ACP agent: a malformed scenario now prints the failing path (`invalid fake agent scenario at turns.0.hold`) and exits 2 (was a valibot stack), so the refusal test can name `hold`.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `deterministic-ordering-and-tests--task-1` | `60e69072..efb33058` | approve-with-notes (notes 1–3 applied) | `a8dfbefa` |
| 2 | `deterministic-ordering-and-tests--task-2` | `a4dbad7e..aa62b4bd` | approve-with-notes (empty-chat finding applied after ruling) | `0b4c58eb` |
| 3 | `deterministic-ordering-and-tests--task-3` | `60e69072..323b8493` | approve-with-notes (notes 1–3 applied) | `a3b2d640` |
| 4 | `deterministic-ordering-and-tests--task-4` | `6524dfc0..38abe61d` | approve-with-notes (frozen-clock tests, reset removed) | `1c61f683` |
| 5 | `deterministic-ordering-and-tests--task-5` | `60e69072..1111a064` | approve-with-notes (teardown, removal check) | `6155f519` |
| 6 | `deterministic-ordering-and-tests--task-6` | `ee14520f..ea52f0e8` | approve | `b87943be` |
| 7 | sequential | `8493c5cc..1252652d` | approve-with-notes (structure split, R4/R2/R5 gaps applied) | — |
| 8 | sequential | `511eae86..c898d8e5`, `f8b87ec5` | parent check (docs-only, test-first); iteration 2 drops the issue template | — |

Integration fix after merging Tasks 1–6: `8a8b093e` (the held-turn contract test used `Bun.sleep`, which the contracts guard forbids). Final whole-branch review: approve-with-notes; both notes applied (`f4c5a541` ui-chat empty-chat scenario, `a731b05f` R1 scans `tests/support`).

Evidence highlights: `bun run check` exit 0 after every merge and at `a731b05f`; #255 acceptance 50/50 beside a parallel `bun test`; #252 "New messages control", "Message arrives right after the user scrolls up", "View at the bottom follows" 50/50 each under full CPU load; the race test fails on the old hook; R1/R4/R5 mutation checks fail as expected. Journey cache: the changed journey "Clone progress and Cancel / Progress is shown" re-recorded with no cache delta, because its `agent.act` steps run before the paused state and keep the same keys; `bun run test:journeys:replay` passed (171).

Iteration 2: the user ruled the flaky issue template outside the scope of fixing the issues. `.github/ISSUE_TEMPLATE/flaky-test.md` is removed, the `AGENTS.md` rule stays, and the `repo-scaffold` delta, design D9, proposal, plan and tasks 8.2 are updated (`f8b87ec5`). No GitHub label is needed.

---

## Next step

Run `/opsx-verify deterministic-ordering-and-tests`.
