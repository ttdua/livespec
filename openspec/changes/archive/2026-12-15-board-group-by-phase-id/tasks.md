## 1. Group changes by phase id

Blocked by: none

- [x] 1.1 Add `phaseLabel(id)` and `phaseOrder(rows, flows)` in `apps/web/src/lib/features/board/domain/phase-order.ts` with unit tests in `tests/web/board/phase-order.test.ts` (label rule; newest readable version first; older-only ids walked in flow order after their predecessor; no-predecessor id first; unreadable ids last by id) (design D2, D3)
- [x] 1.2 Change `changeGroups(rows, issues, order)` in `board/domain/change-groups.ts` to key phase groups `phase:<id>` in the given order with `phaseLabel` labels; drop `PHASE_LABEL`; update `tests/web/board/change-groups.test.ts` and `tests/web/board/support.ts` (phase id per row, scenarios "Two phases of one kind are two groups", "A phase only in an older pinned version keeps its place", "A phase in no readable flow is still shown")
- [x] 1.3 Add `packs: Pick<PacksService, "list">` to `createBoardService`, call `packs.list()` once per read in the same `Promise.all`, map versions to `{ id, number, phaseIds }`; bind `PacksToken` in `apps/web/src/lib/server/composition/wire.ts`; extend `tests/web/board/board-service.test.ts` so 1 and 20 rows make one `list` call, add a test that a newer pinned version's order shows in the groups, and fix `tests/web/dev-fixture/board-seed.test.ts` wiring; run `bun run lint` (design D1)

## 2. Two-reviews fixture and journey

Blocked by: 1

- [x] 2.1 Add the `two-reviews` pack source to `apps/web/src/lib/features/dev-fixture/server/fixture-pack.ts`, `installPack` to `BoardSeedPorts` (`board-seed-steps.ts`, `board-seed-ports.ts`), and the `two-reviews` board scenario (`board-seed.ts`, `BOARD_SCENARIOS` in `dev-fixture/schemas/seed.ts`, the `BoardScenario` unions in `tests/journeys/support/seed.ts` and `tests/e2e/support/fixture.ts`) with one change in `review-1` and one in `review-2`; cover it in `tests/web/dev-fixture/board-seed.test.ts` (design D4)
- [x] 2.2 Add the journey `Changes list groups / Two phases of one kind are two groups` to `tests/journeys/board-changes.journey.ts`, record it (`bun run test:journeys --workers 1`) and commit any new `.e2e/cache/` entries; confirm the full `bun run test:journeys:replay` passes, including `settings-pack.journey.ts` run after the new journey (the `two-reviews` pack stays installed in the shared dev store)
- [x] 2.3 Run `bun run check`
