# Verification Report

**Change**: `board-group-by-phase-id`
**Verified at**: `2026-12-15T09:40Z`
**Iteration**: `2`
**Verifier**: parent session (fresh `bun run check`, journey replay, manifest check) + superspec.verifier (independent evidence, read-only)

---

## 1. Structural Validation (`openspec validate board-group-by-phase-id`)

- [x] The command passes for this change

**Result**:

```text
Change 'board-group-by-phase-id' is valid
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked (6 of 6: 1.1–1.3, 2.1–2.3)

| Open task | Reason | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- [x] REMOVED: not applicable
- [x] RENAMED: not applicable

Paths under `apps/web/src/lib/features/board/`.

| Requirement | Operation | Status | Evidence (file:line) or reason |
|---|---|---|---|
| Changes list groups: one group per phase id, `Not started` first, `Closed` last, empty groups hidden | MODIFIED | Pass | `domain/change-groups.ts:39-43` (`phase:<id>` key), `:52-61` |
| Only started, open changes set the order | MODIFIED | Pass | `domain/phase-order.ts:33` |
| Newest readable pinned version sets the order | MODIFIED | Pass | `domain/phase-order.ts:35-37` |
| Older versions walked newest first in flow order; id after its predecessor, or first | MODIFIED | Pass | `domain/phase-order.ts:14-23` (`mergeOlder`), `:38` |
| Ids in no readable flow last, code-unit order | MODIFIED | Pass | `domain/phase-order.ts:39-43` (`toSorted()` with no comparator) |
| Label rule | MODIFIED | Pass | `domain/phase-order.ts:7-11` |
| Group identified by id (no merge on equal labels or on `closed`) | MODIFIED | Pass | `domain/change-groups.ts:38-43`, `:52` |
| Fixed number of service reads (Board read, unchanged) | — | Pass | `server/board.service.ts:36-41`: one `packs.list()` in the existing `Promise.all` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test
- [x] The project test command was run fresh in this step

**Test command**: `bun run check` (typecheck, lint, format:check, `bun test`, build), cwd = worktree
**Result**: exit 0; `bun test` 6129 pass, 3 skip, 0 fail (re-run fresh in iteration 2)

**Journeys** (iteration 1 run; iteration 2 only adds a TSDoc comment, so not re-run): `CHROME_HEADLESS_SHELL_PATH=<Chrome for Testing 159.0.8154.59> bun run test:journeys:replay`. Exit 0; 20 files passed, 120 tests passed.
**Focused (verifier)**: `bun test tests/web/board tests/web/dev-fixture`. Exit 0; 170 pass, 0 fail.

| Scenario | Test |
|---|---|
| Groups in flow order | `tests/web/board/change-groups.test.ts:11`; journey `tests/journeys/board-changes.journey.ts:10` |
| A change without a spec delta stays in its phase group | `change-groups.test.ts:26`; journey `board-changes.journey.ts:34` |
| Two phases of one kind are two groups | `change-groups.test.ts:162`; `tests/web/dev-fixture/board-seed.test.ts:307`; journey `board-changes.journey.ts:22` |
| A phase only in an older pinned version keeps its place | `change-groups.test.ts:171`; `tests/web/board/phase-order.test.ts:40` |
| Several phases only in an older pinned version keep their order | `change-groups.test.ts:188`; `phase-order.test.ts:50` |
| An unreadable newest version does not set the order | `change-groups.test.ts:198`; `phase-order.test.ts:67` |
| A phase in no readable flow is still shown | `change-groups.test.ts:180`; `phase-order.test.ts:76` |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code
  - D1: `board.service.ts:19,27,36-48`; `wire.ts:730`.
  - D2: `phase-order.ts`.
  - D3: `phase:<id>` key and `phaseLabel`; `PHASE_LABEL` removed (grep finds none).
  - D4: `fixture-pack.ts:28-34,62`; `board-seed.ts:150-170`; `board-seed-ports.ts:47-50`.
- [x] Contracts in plan.md, with apply.md Contract deviations (`none`), match the code:

| Contract | Result |
|---|---|
| `PinnedFlow` | matched, `phase-order.ts:4` |
| `phaseLabel` | matched |
| `phaseOrder` | matched |
| `changeGroups` | matched: third argument `order`, key `phase:<id>` |
| `BoardServiceDeps.packs` | matched |
| `BoardSeedPorts.installPack` | matched, `board-seed-steps.ts:25` |
| `BOARD_SCENARIOS` (`two-reviews`) | matched, `schemas/seed.ts:91`; unions in `tests/journeys/support/seed.ts:177` and `tests/e2e/support/fixture.ts:67` |
| `twoReviewsPackSource` | matched: phases, kinds and gates at `fixture-pack.ts:28-34`; skill `fixture-pack-skill` |

**Drift warnings** (non-blocking): None

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean (`git status --porcelain` empty before this receipt)

**Commit range**: `e823533c..2cdae2a5` (8 commits), plus this verify receipt. Iteration 2 adds `b13bd314` (the `changeGroups` precondition doc) and `2cdae2a5` (apply receipt).

---

## Issues

- **CRITICAL**: none
- **WARNING**: none
- **SUGGESTION**:
  1. Done in iteration 2: `domain/change-groups.ts` TSDoc states the `order` precondition.
  2. Track the packs read cost in ttdua/livespec#206 (not in scope here).
  3. `tests/web/board/board-service.test.ts` and `tests/web/dev-fixture/board-seed.test.ts`: share one pack-list fixture builder if a third user appears.
  4. At archive, reword the `ui-board` Purpose line from "the phase kinds" to the phase ids of the pinned flow (design Risks).

## Overall Decision

- [x] PASS: proceed with `/opsx-continue` to finalize
- [ ] PASS_WITH_WARNINGS
- [ ] FAIL

**Next step**: run `/opsx-continue` in the worktree to create the finalize artifact, then `/opsx-archive`.
