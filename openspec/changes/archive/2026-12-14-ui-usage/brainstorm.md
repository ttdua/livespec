## Design Summary

`ui-usage` (issue ttdua/livespec#59) gives the workbench its Usage page and the per-change cost that lists and the change dialog show. Scope, acceptance criteria and decisions are settled in the issue and in `10-user-and-web-ui.md` › Usage and metrics; this brainstorm confirms them and records the two points the codebase left open.

**Usage page (app level, `/usage`).**
- Views: Cost (API-equivalent estimate, not a bill), Tokens (uncached input, output, cache read, cache write, cache hit rate) and Breakdown (by provider, agent, model, tier, role, project, change, phase). Limits stays after v1.
- Windows 24h / 7d / 30d / 90d; filters by project and by change (the only filters `UsageReports` offers, matching "also filtered per project and per change").
- A stacked daily chart: each day's bar is split by provider (Cost) or by token kind (Tokens). The totals shown next to the chart equal the sum of the chart.
- Unpriced models are labelled as unpriced, never shown as zero; partial costs show the priced amount and the number of unpriced records.
- Workflow metrics: cost per change, per merged change, per phase, per unit and round; first-attempt green rate and rounds per unit; stuck count; findings per review; decider answers and fallbacks; cache hit rate per role and model and cache loss after effort changes; tier mix; time per phase and waiting for the user.
- Settings on the page: price overrides, model aliases and the retention setting, as forms that show refused values on their fields and refresh the page in the same request.

**Per-change cost.** One batched read gives the cost of many changes at once (board cards, lists, the change dialog), so a list of 20 changes costs the same number of requests and service calls as a list of one.

**Cost group.** A component for one change: total so far (over retained records), per phase, per unit, cache hit rate. `ui-usage` builds and proves it on the dev fixture dialog; mounting it in the change dialog is `ui-timelines` #56, which owns the `change` dialog kind (issue bodies updated on 2026-12-14 to break the mutual dependency: #59 no longer depends on #56).

**Reusable pieces for later `ui-*` changes.** The request-count test helper (render 1 and 20 rows, count remote requests and service calls) and the mapping from domain errors to `error()` / `invalid(issue...)`.

**User journeys.** One e2e Army journey per spec scenario whose actor is the user, with the recorded cache committed, and a scenario ↔ journey matrix in the change.

**Change to a living spec.** `usage-metrics` › "Usage aggregates" groups records by one attribute only, which cannot give a daily chart stacked by provider. This change modifies that requirement: cost aggregates accept an optional second grouping (`stackBy`), and every row then carries its sub-rows, with the row equal to the sum of its sub-rows. All other `usage-metrics` requirements stay as specified.

**Docs.** `03-change-breakdown.md`/`.json` and `04-change-briefs.md` are brought in line with the issues: `ui-usage` lists `ui-timelines` as unblocked and its out-of-scope; `ui-timelines` is wave 10 with `shaping`, `units-and-evidence` and `ui-usage` as dependencies.

## Alternatives Considered

### Alternative A: Stacked series from the usage service (`stackBy`)
- **Approach**: extend `UsageReports.costs` with an optional second grouping; one query per view returns day rows with per-provider (or per-token-kind) sub-rows.
- **Pros**: matches the design (stacked by provider); one request per view; totals are exact integer sums computed in one place.
- **Cons**: a small delta to `usage-metrics` (package API change).
- **Why chosen**: see Agreed Approach.

### Alternative B: Keep the service as is
- **Approach**: Tokens stacked by token kind from existing rows; Cost shows one unstacked bar per day.
- **Pros**: no backend change.
- **Cons**: departs from the design's stacked-by-provider Cost chart.
- **Why not chosen**: loses the main Cost chart of the design for a small saving.

### Alternative C: One query per provider
- **Approach**: the page queries the daily aggregate once per provider and stacks them on the client.
- **Pros**: no backend change.
- **Cons**: requests grow with the number of providers, breaking the fixed-request rule of `30-platform.md` §1b; totals computed on the client.
- **Why not chosen**: violates the remote-functions rules.

### Alternative D: A minimal change dialog inside `ui-usage`
- **Approach**: `ui-usage` registers its own `change` dialog kind to host the Cost group.
- **Pros**: the Cost group appears in a real change dialog within this change.
- **Cons**: takes over `ui-timelines`' scope and conflicts when #56 builds the full dialog.
- **Why not chosen**: the user chose to split the dependency instead: `ui-usage` ships the component, #56 mounts it.

## Agreed Approach

Alternative A (approved by the user on 2026-12-14), with the Cost group split from the change dialog as agreed: `ui-usage` owns the Usage page, the batched per-change cost and the Cost group component; `ui-timelines` #56 mounts the component in the change dialog.

## Key Decisions

- `stackBy` on cost aggregates, as a modification of the `usage-metrics` "Usage aggregates" requirement (user).
- The Cost group is a component proven on the dev fixture dialog; `ui-timelines` #56 mounts it (user).
- Page filters are project and change only, as `UsageReports` and the design define (proposed, not objected to).
- Days follow the browser's time zone, sent with the query (proposed, not objected to).
- "Total so far" in the Cost group covers all retained records of the change, not a window (proposed, not objected to).
- The chart is drawn without a new dependency (proposed, not objected to).

## Open Questions

None.
