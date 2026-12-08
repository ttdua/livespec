## Design Summary

**Intent.** The workbench records what every agent step costs and turns those records into workflow metrics, so the user sees what a feature costs end to end, where rework spends money, whether the prompt-cache rules work, and whether the project mode and the decider behave as intended. This change owns the data and the calculations; the Usage page and the change dialog's Cost group are `ui-usage` (#59).

**Settled by issue #45 (not reopened):**
- Per-step records: agent, model, tier, effort, input, output, cache read and cache write tokens, duration, decider entry; attributed to project, Shaping or change, unit, role and session.
- Prices from pi's model registry, with user overrides and alias mapping; unpriced models shown as such.
- Aggregates by day, provider, model, tier, role, project, change and phase.
- Workflow metrics: cost per change and per merged change, per unit and per fix round, first-attempt green rate, rounds per unit, stuck count, findings per review, cache hit rate and cache loss after effort changes, decider answers and fallbacks, tier mix vs target, time per phase and time waiting for the user.
- Retention 92 days by default.
- Out of scope: subscription limits (Limits view, after v1).
- Acceptance: totals equal the sum of their rows; an unpriced model is never counted as zero cost; records older than the retention are removed.

**Existing requirements built on (`openspec/specs/domain-contracts`):**
- *Usage records*, *Usage retention*: `UsagePort` (`record`, `list`, `deleteBefore`) with `InMemoryUsage` and `describeUsageContract`. This change adds the SQLite adapter that must pass that suite; the port's requirements are not altered.
- *Shared records*: `TokenUsage`, `addUsage`.
- *Domain event catalog*: this change **alters** it by adding one event, `review.finished` (below). No other specified requirement changes.

**What the module provides:**
1. Durable storage of usage records behind `UsagePort`, plus its own settings (retention days, price overrides, model aliases).
2. Prices: a catalog read from pi's model registry, with user overrides winning, and aliases mapping one model id onto another before lookup. A model with no price is reported as unpriced, never as zero.
3. Cost and token aggregates over a filter (time window, project, change) and a grouping (day, provider, model, tier, role, project, change, phase). Totals are the exact sum of their rows; an unpriced row is carried as such and the total says how many rows are unpriced.
4. Workflow metrics computed from usage records plus workflow facts gathered from domain events (change merged, phase entered, verify finished, request opened and answered, review finished, session created).
5. A retention sweep that deletes records older than the retention setting (92 days by default).

**New event `review.finished` (decided in brainstorm).** "Findings per review" has no data source today. The catalog gains `review.finished { changeId, unitId?, phaseKind, persona?, round, findings }`. Every id is filled by the application from the dispatch, never by the reviewing agent (D21: code decides what has one correct answer). `unitId` is present only when the review was dispatched for one unit (build-phase unit review, fix-loop re-review); it is absent for the whole-change reviewer and personas in the review phase and for the advisory spec and plan reviewers in define and plan (no units exist yet). Findings per review is counted per review; mapping whole-change findings onto units is the routing outcome owned by `review-findings` and is not derived here. Shaping has no reviewer, so the event has no Shaping id. `review-findings` emits it later; this change consumes it and tests against the fake bus.

**Attribution comes from the application, per step.** A change's main session lives across phases and may build several units inline, so each record's phase and unit must reflect the application state when the step ran, not when the session was created. The producer (`session-pool`) owns this; the usage spec requires each record to carry its own attribution and never infers it from the session.

**Goals:** correct numbers the UI can show without recomputation; metrics usable as input to the decider's model scores later.
**Non-goals:** UI, subscription limits, billing accuracy (costs are API-equivalent estimates), producing usage records (session-pool, orchestrator and decider own that).
**Anti-goals:** an unpriced model silently costing zero; totals that drift from their rows; agents supplying ids the application already knows.

## Alternatives Considered

### Alternative A: Usage-owned API for review outcomes (`recordReview`)
- **Approach**: the usage module exposes a method other modules call after a review.
- **Pros**: no change to `domain-contracts`.
- **Cons**: breaks the event-driven pattern used for every other workflow fact; couples `review-findings` to `usage`.
- **Why not chosen**: the event catalog is the shared seam; one added event costs less than a second integration style.

### Alternative B: Defer "findings per review" to `review-findings`
- **Approach**: drop the metric from this change.
- **Pros**: smallest scope.
- **Cons**: narrows an approved scope item.
- **Why not chosen**: the issue's scope is settled.

### Alternative C: Store derived metrics instead of computing them
- **Approach**: materialise per-change and per-unit metric rows as events arrive.
- **Pros**: cheap reads.
- **Cons**: every price override or alias change needs a rebuild; harder to keep totals equal to rows.
- **Why not chosen**: records are bounded by 92-day retention; computing from records and facts keeps one source of truth.

## Agreed Approach

Records and workflow facts are stored; prices, aggregates and metrics are computed from them on read through pure domain functions, so a price change applies retroactively and totals always equal their rows. Review outcomes arrive as the new `review.finished` event with application-filled ids and an optional unit (Alternatives A to C rejected above).

## Key Decisions

- Add `review.finished { changeId, unitId?, phaseKind, persona?, round, findings }` to the domain event catalog; ids filled by the application from the dispatch; `unitId` present only for unit-scoped reviews.
- The application emits `review.finished` when the reviewer calls `complete_review`; `findings` is the number of findings recorded in that round. The reviewing agent supplies only finding content (severity, location, evidence, suggested fix), never ids or counts; a reviewer that exits without `complete_review` produces no event.
- Item tools take batches (decided here, recorded for the owning changes in PR #89, `30-platform.md` §2): tools that record items take 1..N items per call and may be called any number of times, each item answered on its own; closing tools such as `complete_review` carry no verdict. Agents judge each item (finding severity, verifier verdict); the application derives the round outcome (`review-clean`). The findings-per-review metric counts recorded findings however they were batched.
- Findings per review are counted per review, not per unit.
- Two more catalog events, decided after the brainstorm gate while drafting the design (the same pattern as `review.finished`; producer briefs updated in PR #92): `unit.attempt-finished { changeId, unitId, round, outcome }` on every finish receipt (feeds first-attempt green rate, rounds per unit, cost per fix round; `verify.finished` cannot tell a start-receipt red from a failed attempt) and `decider.decided { decision, entry, failedEntries }` on every decision (feeds answers vs fallbacks; a usage record cannot tell a failed call from an answer).
- Usage records carry per-step attribution set by the producer; usage never infers phase or unit from the session.
- Unpriced is a distinct value, never zero; totals report the priced sum plus the count of unpriced rows.
- Retention is a usage setting (default 92 days), not part of `AppConfig` or app settings.
- The target tier mix is an input to the metric, owned by `decider-rules`.

## Open Questions

None.
