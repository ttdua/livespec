## Design Summary

Issue ttdua/livespec#100 settles scope, decisions and acceptance criteria; there are no open questions, so this brainstorm confirms the design and records what it alters in the living specs.

The change closes three gaps that `usage-metrics` (#45) left for the remote functions rules (`30-platform.md` §1b), so that `ui-usage` (#59) can build on them:

1. **Many-change reads.** A usage query can name several changes at once, so the workflow metrics read the records of all merged changes in one call instead of one call per change (verify suggestion S1 of `usage-metrics`).
2. **Field issues.** A refused price, alias or usage setting names the field it refers to, the way `projects` already does for its settings, so a form can mark the field.
3. **Live signal.** Changing a price override, a model alias or the retention publishes the app event `usage.settings-changed` after the change is stored, so a screen can follow settings changes (builds on `app-events` #105).

Living requirements involved (cited, none re-decided silently):

- `usage-metrics` › *Price overrides and aliases*: today the refusal is `invalid-price` with a message only. This change keeps the code and the refusal rules and adds the issues; it alters the scenario "Invalid price is refused" to also name the field.
- `usage-metrics` › *Usage settings*: same for `invalid-settings` (retention outside 1 to 3650). It also gains the event after a stored update.
- `usage-metrics` › *Cost per change, phase and merged change* and *Workflow facts*: the result stays equal; only the number of reads changes.
- `domain-contracts` › *Usage records*: `UsagePort` lists by project, change, session and time range; this change adds the many-change filter. *App event catalog* is closed and says a change that needs another app event adds it there; this change adds `usage.settings-changed`.

## Alternatives Considered

### Alternative A: `changeIds` next to `changeId` on `UsageQuery`
- **Approach**: add an optional `changeIds` list; `changeId` stays; both combine with the other filters by AND.
- **Pros**: no break for current callers; one `change_id in (...)` query in SQLite; the fake and the contract suite stay simple.
- **Cons**: two ways to filter by change.
- **Why not chosen**: chosen (see Agreed Approach).

### Alternative B: replace `changeId` with `changeIds`
- **Approach**: one list filter only; callers pass a one-item list.
- **Pros**: a single way to filter.
- **Cons**: breaks every current caller and test of the port for no new capability.
- **Why not chosen**: churn across packages with no benefit to `ui-usage`.

### Alternative C: a batch method on `UsagePort`
- **Approach**: `listMany(queries[])` returning one list per query.
- **Pros**: keeps `UsageQuery` as it is.
- **Cons**: a new port method with its own contract and fake; the caller wants one merged list, not one list per query.
- **Why not chosen**: a wider port surface than the need; the issue settles on a filter.

## Agreed Approach

Alternative A, as the issue states. Field issues reuse the shape of `projects` (`{ path, message }` in `details.issues`). The event is a new entry of the closed app event catalog, published through `publishAfterCommit` by the settings and price services. `ui-usage`, other `UsageQuery` filters and any screen stay out of scope.

## Key Decisions

- `UsageQuery.changeIds` is a filter by any of the given changes, combined with the other filters by AND; an empty list matches no record.
- `invalid-price` and `invalid-settings` keep their codes and carry issues `{ path, message }`, with paths such as `modelId`, `rates.input`, `from`, `to` and `retentionDays`; a refusal reports every wrong field, not only the first.
- `usage.settings-changed` is an app event (no project) with a payload that names what changed; it is published only after the change is stored and only when something actually changed, including removals.
- The workflow metrics keep their results; the 20-merged-change case reads the records in one call.

## Open Questions

None. The exact event payload field names and where the issue helper lives are implementation details for `design.md`.
