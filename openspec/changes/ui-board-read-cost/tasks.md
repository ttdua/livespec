## 1. Packs pinned flows read

Blocked by: none

- [x] 1.1 Add `PackRepository.flows(ids)` to the SQLite repository (one `where id in` query over `id`, `number`, `manifest`; no query for no id) and the in-memory fake, with repository contract tests (design D1)
- [x] 1.2 Add `PacksService.flows(versionIds)` with span `packs.flows` and attribute `pack.versions`, deduplicating ids (spec `workflow-packs` › "Pinned flows read", "Traced pack commands")
- [x] 1.3 Service tests: flows of the given versions, unknown version absent, one repository read for 1 and 20 ids, empty list, traced span

## 2. Shaping change issues projection

Blocked by: none

- [x] 2.1 Add table `shaping_change_issue` to the Shapings schema and migration `202612310000_shapings_change_issues` with the SQL backfill from approved Shapings (design D3, D5)
- [x] 2.2 Add repository `addChangeIssues(projectId, map)` and `changeIssues(projectId)` to the port, SQLite repository and in-memory fake, with contract tests (merge, ascending, per project)
- [x] 2.3 Write the approved Shaping's change issues in the approval unit through `Prepared.write` (design D4); include the table in the "every command writes in one transaction" state and give the `approve` case a covering brief
- [x] 2.4 Rewrite `changeIssues` in `reads.ts` to read the projection; remove `approvedBriefs` from port, repositories and contract
- [x] 2.5 Delete `shaping_change_issue` in the dev fixture `clearBoardData` (`apps/web/src/lib/features/dev-fixture/server/fixture-reset.ts`) with a test
- [x] 2.6 Tests: refused approval records nothing, read does not parse briefs, backfill from a pre-migration store; existing "Change issues read" tests stay green

## 3. Board reads pinned flows only

Blocked by: 1

- [x] 3.1 Add `pinnedVersionIds(rows)` to the board domain (distinct `pin.versionId` of started rows, same filter as `phaseOrder`) with a unit test
- [x] 3.2 Change `createBoardService` deps to `packs: Pick<PacksService, "flows">` and chain `flows(pinnedVersionIds(rows))` after `listChanges`, other reads concurrent (design D2)
- [x] 3.3 Update `tests/web/board/board-service.test.ts`: call counts with `flows`, the pinned-ids scenario, flow-order tests on the `flows` fake; run `bun run check` and `bun run test:journeys:replay`
