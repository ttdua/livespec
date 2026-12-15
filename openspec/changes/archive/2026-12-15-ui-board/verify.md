# Verification Report

**Change**: `ui-board`
**Verified at**: `2026-12-15 13:35`
**Iteration**: `1`
**Verifier**: the parent agent (fresh gate, Playwright and journey runs), with independent evidence from `superspec.verifier` for checks 1–6 on `7ca6a151`. The parent re-checked those on HEAD `94a7e862`.

---

## 1. Structural Validation (`openspec validate ui-board`)

- [x] The command passes for this change

**Result**:

```text
Change 'ui-board' is valid   (exit 0, cwd = worktree, HEAD 94a7e862)
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked (32 of 32; `grep -c "^- \[ \]"` gives 0)

| Open task | Reason | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- [x] REMOVED: not applicable (none)
- [x] RENAMED: not applicable (none)

| Requirement | Operation | Status | Evidence (file:line) or reason |
|---|---|---|---|
| change-lifecycle / Change list read | MODIFIED | Pass | `packages/changes/src/server/ports.ts:30`, `server/reads.ts:53-55,70`, `store/change-repository.ts:90`, `fakes/repository.ts:55`, `server/changes-service.ts:31` |
| shaping / Shapings service surface | MODIFIED | Pass | `packages/shapings/src/server/shapings-service.ts:37` (`changeIssues`) |
| shaping / Change issues read | ADDED | Pass | `packages/shapings/src/domain/change-issues.ts`, `server/reads.ts:88-92`, `server/ports.ts:62`, `store/shaping-repository.ts:211`, `shapings-service.ts:74-75` |
| ui-board / Changes list groups | ADDED | Pass | `apps/web/src/lib/features/board/domain/change-groups.ts:52-66` |
| ui-board / Board group display | ADDED | Pass | `change-groups.ts:55`, `domain/shaping-groups.ts:5-11`, `components/BoardGroup.svelte:10`, `routes/projects/[project]/+page.svelte:10`, `shapings/+page.svelte:10` |
| ui-board / Closed outcome | ADDED | Pass | `change-groups.ts:22-23` |
| ui-board / Shapings list groups | ADDED | Pass | `shaping-groups.ts:5-38` |
| ui-board / Board row content | ADDED | Pass | `components/BoardRow.svelte:24`, `shaping-groups.ts`, `domain/status-text.ts` |
| ui-board / Change row details | ADDED | Pass | `change-groups.ts`, `domain/status-line.ts:29` |
| ui-board / Time since the last update | ADDED | Pass | `domain/format.ts:6`, `hooks/use-board.svelte.ts:6,40` |
| ui-board / Board row links | ADDED | Pass | `BoardRow.svelte`, `routes/projects/[project]/changes/[change]/+page.svelte`, `shapings/[shaping]/+page.svelte` |
| ui-board / Board row order | ADDED | Pass | `domain/order.ts:4` |
| ui-board / Start from the board | ADDED | Pass | `change-groups.ts` (actions), `domain/pending.ts`, `server/board-actions.ts`, `remote/board.remote.ts:49` |
| ui-board / Pause from the board | ADDED | Pass | the same files, `board.remote.ts:50` |
| ui-board / Board updates live | ADDED | Pass | `server/board-tokens.ts:15-39` (`BOARD_EVENTS`), `server/board-stamps.ts` |
| ui-board / Board read | ADDED | Pass | `board.remote.ts:20-25`, `server/board.service.ts:21-40` |
| ui-board / Board actions | ADDED | Pass | `board.remote.ts:36-47`, `board-actions.ts`, `schemas/board-action.schema.ts:6` |
| ui-board / Board live stream | ADDED | Pass | `board.remote.ts:28-34`, `board-tokens.ts:33-39`, `board-stamps.ts:16` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test. The verifier checked each title by grep; the table is in plan.md "Scenario → test" and apply.md's matrix.
- [x] The project tests were run fresh in this step, on HEAD `94a7e862`, cwd = worktree:

| Command | Exit | Result |
|---|---|---|
| `bun run check` (typecheck, lint, format, `bun test`, build) | 0 | 5937 pass, 0 fail |
| `bun run test:e2e` (Playwright, `CHROME_HEADLESS_SHELL_PATH` = Chrome for Testing 159.0.8154.59) | 0 | 114 passed |
| `bun run test:journeys:replay` (strict, `CI=1`) | 0 | 115 passed, 140 replayed |

| Scenario | Test |
|---|---|
| Changes list groups / Groups in flow order | `tests/web/board/change-groups.test.ts`, journey `board-changes.journey.ts` |
| Changes list groups / A change without a spec delta stays in its phase group | `change-groups.test.ts`, journey |
| Board group display / Empty groups are hidden | `change-groups.test.ts`, journey |
| Board group display / Closed is folded | `change-groups.test.ts`, journey |
| Closed outcome / Shipped and abandoned are told apart | `change-groups.test.ts`, journey |
| Shapings list groups / Shapings grouped by status | `tests/web/board/shaping-groups.test.ts`, journey `board-shapings.journey.ts` |
| Board row content / Shaping row | `shaping-groups.test.ts`, journey |
| Change row details / Row shows every reason | `change-groups.test.ts`, journey |
| Time since the last update / Time advances without a request | `tests/web/board/format.test.ts`, `tests/e2e/board-actions.e2e.ts` |
| Board row links / Row opens the change page | journey |
| Board row order / Waiting rows come first | `tests/web/board/order.test.ts`, journey |
| Start from the board / User starts a ready change | journey |
| Start from the board / Blocked change offers no Start | `change-groups.test.ts`, journey |
| Start from the board / Refused start keeps the row | `board-actions.e2e.ts` |
| Pause from the board / User pauses a running change | journey |
| Pause from the board / A waiting change can be paused | `change-groups.test.ts`, journey |
| Board updates live / New waiting reason appears live | `tests/e2e/board-live.e2e.ts` |
| Board updates live / Created change appears live | `board-live.e2e.ts` |
| Board read / One and twenty rows | `tests/web/board/board-service.test.ts`, `tests/e2e/board-request-count.e2e.ts` |
| Board read / Unknown project | `board-actions.e2e.ts` |
| Board actions / Change of another project | `tests/web/board/board-actions.test.ts`, `board-actions.e2e.ts` |
| Board actions / Single-flight refresh | `board-live.e2e.ts` |
| Board live stream / Other project ignored | `tests/web/board/board-tokens.test.ts`, `board-live.e2e.ts` |
| Board live stream / Disconnect releases the subscription | `board-tokens.test.ts`, `board-live.e2e.ts` |
| Change list read / One call, every status | `packages/changes/src/server/reads.test.ts` |
| Change list read / Last update time | `reads.test.ts` |
| Shapings service surface / Unknown Shaping, Blank decline reason, Blank change-request note | existing `packages/shapings/src/server/commands.test.ts` (unchanged) |
| Change issues read / Created and amended changes carry their issues | `packages/shapings/src/server/reads.test.ts`, `domain/change-issues.test.ts` |
| Change issues read / Two Shapings cover one change | `reads.test.ts`, `change-issues.test.ts` |
| Change issues read / Open and declined Shapings do not count | `reads.test.ts` |
| Change issues read / Fixed number of queries | `reads.test.ts` |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code: D1–D11 matched (verifier table), with D3/D6 as amended (stamp token).
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code.

**Per Contracts entry**:
- **Matched** (compared with the files cited in section 3 and `apps/web/src/lib/server/composition/{tokens.ts:158-159,wire.ts:271,719-732,compose.ts:88-96,259-263}`):
  - `ChangeRepository.lastStepAt`, `ChangeRow`, `ShapingRepository.approvedBriefs`, `issuesByChange`, `ShapingsService.changeIssues`;
  - `BoardAction`, `BoardRow`, `BoardGroup`, `Board` (stamp version), `BoardService`, `BOARD_EVENTS`, `boardTokens`, `BoardStamps`;
  - `runBoardAction`, remote `getBoard`, `watchBoard`, `startChange`, `pauseChange`;
  - `BoardToken`, `BoardStampsToken`, `AppAdapters.decorateBoardService`, `UiAdapters`, and the fixture commands.
- **Matched after a plan update in this run:** `boardActionSchema`. The plan entry was stale (`v.object` of strings) and is now updated to the strict id schema, recorded as a deviation.
- **apply.md deviations:**
  - `BoardList` `kind` dropped: matches the callers.
  - Live-token redesign: matches D3/D6 and the code.
  - Strict action schema: matches.
  - Seed 2 ms gap: matches `apps/web/src/lib/features/dev-fixture/server/seed-projects.ts`.

**Drift warnings** (non-blocking): None open. The one drift found (stale `boardActionSchema` entry) is fixed in `93d704fb`.

---

## 6. Clean Tree

- [x] `git status --porcelain` is empty (0 lines) on HEAD `94a7e862` before this receipt
- [x] Commit range `02ba77e0..HEAD`

---

## Issues

**CRITICAL**: none.

**WARNING**: none. The verifier's W1 (stale `boardActionSchema` contract) was fixed in this run, and W2 was a false alarm (the code matches the plan).

**SUGGESTION**: every remaining trade-off is tracked as an issue, with no untracked debt:
- **#199**: fixed test ports (4399, 4410) block parallel worktrees.
- **#200**: store change issues as a projection if `changeIssues` latency grows.
- **#201**: group by phase id once a pack has two phases of one kind.
- **#56** (comment): `ui-timelines` replaces the change and Shaping placeholder routes and updates the row-link journey if the URL changes.
- **#198** (comment): the new compose-heavy `seedBoard` fixture test shares the CI timeout risk.

**Fixed during verify** (not debt):
- **Design doc:** `docs/design/workbench/10-user-and-web-ui.md` now matches the approved board (Not started, Closed with Shipped/Abandoned, no Fixes).
- **Journey assertions:** they now pin the started row and the blocking dependency name, and use per-test `const board`.
- **Fixture reset:** it now also clears the `usage_requests` facts created by fixture signals (`2ef23533`, with a test).
- **Flaky journey:** "Project list / Projects are listed" was flaky before this change. Its fix (`fix/project-list-order` `e7c17e51`) is cherry-picked here as `082c34a1`, and replays went 115/115 twice.

---

## Overall Decision

**PASS**
