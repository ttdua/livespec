## Design Summary

Every board read (including each live refresh) should cost work proportional to what the board shows, not to how much history the store has accumulated. Two accepted debts are paid together (issue #206, merged with #200):

1. **Pack flows.** The board needs the phase ids, in flow order, of the pack versions pinned by the project's open started changes. Today it loads every installed pack and every version's manifest (`PacksService.list()`, accepted debt in archived change `board-group-by-phase-id`, design D1 / Risks). The board will instead ask the packs service for the flows of just those pinned versions, in one call.
2. **Change issues.** The board shows the issue numbers each change covers. Today `changeIssues(projectId)` reads and parses the brief of every approved Shaping of the project on each read (accepted in `ui-board` design, Risks). Instead, the covered issues are recorded once, when a Shaping is approved, and the read returns the stored records with one indexed query. Existing approved Shapings are backfilled when the store migrates.

Why now: live refresh re-reads the board on every board event, so both costs are paid repeatedly and grow silently with installed pack versions and approved Shapings. No latency has been measured yet; this keeps refresh cheap as data accumulates.

Goals:
- One packs call per board read whose cost depends on the pinned versions only.
- `changeIssues` cost independent of the number of approved Shapings; same result as today.
- Board groups, order, content and request count unchanged.

Non-goals:
- No change to `phaseOrder` or to the grouping rules of `ui-board`.
- No change to the settings pack list (`PacksService.list()` stays as is for its other callers).
- No caching layer in the web app.

Anti-goals:
- A board that shows different issues or groups than before for the same data (backfill must reproduce the current mapping exactly).
- A read whose call count grows with rows or pinned versions (keeps the "fixed number of service reads" rule).

Existing requirements touched (each is altered explicitly, not silently):
- `ui-board` › "Board read": stays a fixed number of service reads; the packs read becomes one call scoped to the pinned versions and runs after the change list is known.
- `workflow-packs`: gains a read of the flows of given version ids.
- `shaping` › "Change issues read": same returned map and scenarios, now served from records written at approval; the "Fixed number of queries" scenario stays.
- `shaping` approval: approving a Shaping also records its change issues in the same transaction.

## Alternatives Considered

### Alternative A: Projection written at approval (chosen for change issues)
- **Approach**: Record `(project, change, issue)` rows in the approving transaction; read them with one indexed query; migration backfills from approved briefs.
- **Pros**: Read cost independent of Shaping count; reuses the existing pure mapping to write rows; atomic with approval.
- **Cons**: New table and migration with backfill; approval writes one more table.
- **Why chosen**: Fixes the root cause, as #200 suggested.

### Alternative B: In-process memo keyed by the Shapings version
- **Approach**: Cache the parsed map per project and recompute when `shapingsVersion` changes.
- **Pros**: No migration, no schema change.
- **Cons**: Every Shaping event still re-parses all approved briefs, so cost still grows with Shapings; cache state per process.
- **Why not chosen**: Reduces frequency, not the growth the issue targets.

### Alternative C: One packs read per pinned version (for flows)
- **Approach**: Call an existing per-version read for each distinct pinned version.
- **Pros**: No new packs API.
- **Cons**: Call count grows with pinned versions, breaking the fixed-read rule (already rejected in `board-group-by-phase-id` D1).
- **Why not chosen**: Violates `ui-board` › "Board read".

## Agreed Approach

Alternative A for change issues, plus a single batched packs read of the pinned versions' flows (the batched counterpart of Alternative C). The user approved this pair in the conversation. The packs read runs after the change list is read, because the pinned versions come from it; the board's other reads stay concurrent.

## Key Decisions

- Change issues use a stored projection written at approval, with a backfill migration in the `shapings` set (user approved the schema change).
- The board's packs read takes only the distinct pinned version ids of open started changes; an empty set means no pinned flow (the read may be skipped or return empty, builder's call).
- Unknown version ids are simply absent from the result, so `phaseOrder` keeps treating them as unreadable (their phases go last), as today.
- `phaseOrder` and the shown board are unchanged.

## Open Questions

None.
