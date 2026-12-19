## Context

`createBoardService.read` (`apps/web/src/lib/features/board/server/board.service.ts`) runs `listChanges`, `changeIssues`, `listShapings` and `packs.list()` concurrently, then maps every installed version to a `PinnedFlow` for `phaseOrder`. `listPacks` (`packages/packs/src/server/list-packs.ts`) runs one `versions(packId)` query per pack and parses each version row, including the `skills` snapshot column (base64 files). `changeIssues` (`packages/shapings/src/server/reads.ts`) loads every approved Shaping row (`approvedBriefs`) and runs `issuesByChange` over the parsed briefs. Pack versions are insert-only, so a version id's flow never changes.

## Goals / Non-Goals

**Goals:** see `brainstorm.md` (cost bounded by pinned versions and by the change issues of the project; board output and request count unchanged).

**Non-Goals:** changing `phaseOrder`, `issuesByChange` semantics, or `PacksService.list()`.

## Decisions

**D1. `PacksService.flows(versionIds)` returns `{ id, number, phaseIds }[]` for the known ids.** One repository read `PackRepository.flows(ids)` selects only `id`, `number` and `manifest` of `workflow_pack_version` `where id in (...)`, so the `skills` column is never read. Unknown ids are absent; an empty id list returns `[]` without a query. Order of the result is unspecified (`phaseOrder` sorts by number). Runs in span `packs.flows` with attribute `pack.versions` (count of distinct given ids). The board calls it even with no id (one call either way).
- Alternative: reuse `version(id)` per pinned id. Rejected: call count grows with pinned versions (`board-group-by-phase-id` D1).
- Alternative: add `versionIds` to `list()`. Rejected: mixes two reads with different callers.
- The result shape matches the board's `PinnedFlow`, so the board passes it through unchanged.

**D2. The board chains the packs read on `listChanges`, other reads stay concurrent:** `Promise.all([listChanges(p).then(rows => flows(pinnedVersionIds(rows)).then(f => [rows, f])), changeIssues(p), listShapings(p)])`. `pinnedVersionIds` (board domain) returns the distinct `pin.versionId` of open started rows, the same filter `phaseOrder` uses. The board's deps become `packs: Pick<PacksService, "flows">`.

**D3. Change issues are a projection table `shaping_change_issue (project_id, change_id, issue)`, primary key `(project_id, change_id, issue)`.** The key's prefix serves `where project_id = ?` and makes merging across Shapings an `on conflict do nothing` insert. No `shaping_id` column: no read needs it, and approved Shapings are never reverted.

**D4. Approval writes the projection inside its unit.** `prepareApproval` returns `write: (repo) => repo.addChangeIssues(projectId, issuesByChange([{ brief, outcome }]))`, so the rows commit or roll back with the approval. `issuesByChange` stays the pure mapping. Repository port: `addChangeIssues(projectId, map)` and `changeIssues(projectId)` (map, numbers ascending); `approvedBriefs` is removed with its contract test once unused.

**D5. Backfill in SQL inside migration `202612310000_shapings_change_issues`.** It creates the table, then inserts from approved Shapings with a brief using SQLite JSON functions: created entries via `json_each(outcome, '$.created')` joined to `json_extract(brief, '$.changes[' || index || '].covers')`, and amendments via `json_each(brief, '$.amendments')` whose `changeId` is in `json_each(outcome, '$.amended')`, with `insert or ignore`. SQL keeps the migration independent of future TypeScript parsers.
- Alternative: backfill in TypeScript with `rowToShaping` + `issuesByChange`. Rejected: ties a frozen migration to evolving parsers.

## Risks / Trade-offs

- [SQL backfill and `issuesByChange` could disagree on edge cases (missing index, empty covers)] → A migration test seeds approved Shapings through the pre-migration schema, migrates, and compares `changeIssues` with `issuesByChange` over the same briefs.
- [Corrupt brief JSON makes the migration fail] → Same failure mode as today's read, which throws on corrupt rows; the migration fails loudly instead of the board.
- [The packs read now waits for `listChanges`] → One extra sequential round trip on a local SQLite read; still one call.
- [Dev fixture reset (`clearBoardData`) leaves projection rows behind] → It deletes `shaping_change_issue` with the other Shaping tables.
- [A Shaping approved by a build without the projection write] → Not possible: the migration and the write ship together.

## Migration Plan

Migration `202612310000_shapings_change_issues` runs on startup with the other sets. Rollback: the table is additive; an older build ignores it.
