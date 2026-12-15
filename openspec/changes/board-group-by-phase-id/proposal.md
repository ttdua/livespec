## Why

The board groups started changes by the kind of their current phase. Pack manifest validation already accepts two phases of one kind (only phase ids must be unique), so a pack with `review-1` and `review-2` merges both steps into one `Review` group and hides where each change is. The lifecycle identifies phases by id; the board should too (issue #201).

## What Changes

**Changes list groups**
- From: one group per phase kind in flow order (`Define` for `specify`, `Plan`, `Build`, `Review`, `Ship`).
- To: one group per phase id in the pinned flow's order, labelled by the id title-cased with `-`/`_` as spaces. Order follows the newest pinned version among open changes; ids only in older pinned versions are inserted after their predecessor in their own flow; ids in no readable flow go last before `Closed`, by id.
- Reason: two phases of one kind are distinct workflow steps.
- Impact: non-breaking. Bundled-pack boards are unchanged, since its ids (`define`, `plan`, `build`, `review`, `ship`) title-case to the current labels.

**Board read**
- The board service additionally reads the installed packs' flows once per board read; the read stays a fixed number of service reads and one `getBoard` request.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ui-board`: requirement "Changes list groups" groups started changes by phase id in flow order instead of by phase kind.

## Impact

- `apps/web/src/lib/features/board/domain/change-groups.ts` (grouping, labels, flow order).
- `apps/web/src/lib/features/board/server/board.service.ts` and its binding in `apps/web/src/lib/server/composition/wire.ts` (new `packs.list` dependency).
- Dev fixture: a board scenario on a pack with two `review` phases (`apps/web/src/lib/features/dev-fixture/`), a journey in `tests/journeys/board-changes.journey.ts` and its recorded cache.
- Tests: `tests/web/board/change-groups.test.ts`, `tests/web/board/board-service.test.ts`.
- No dependency, schema, public API or CLI change.
