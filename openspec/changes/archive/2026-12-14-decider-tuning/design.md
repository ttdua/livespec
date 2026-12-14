## Context

`@livespec/decider-system-one` stores parameters, per project mode, in the `deciders` migration set:
- effort cut points and `lowerMargin` in `decider_effort_params`;
- tier cut points in `decider_tier_params`.

Every session and effort decision is stored in `decider_decisions` with Jev's probabilities, score, the parameters used and the level (`DecisionRecord.effort`, `.tier`). `decider-rules` holds the position rule (`quantileAt`, `frontierCut` in `packages/decider/src/rules/cutpoints.ts`) and `MODE_TARGETS`.

`usage-metrics` computes workflow metrics (`computeWorkflowMetrics`, `UsageReports.workflow`) with builder rates per model and tier. The session pool calls `decideSession` at launch (`session-pool/src/server/launch-decision.ts`) and `decideEffort` at milestones (`session-pool/src/server/milestones.ts`).

brainstorm.md holds the agreed behaviour. This file records only how it is built.

## Goals / Non-Goals

**Goals:**
- Keep the tuning logic pure (`domain/tuning/`), deterministic, and testable on plain arrays of records.
- Tune from data the decider module already records, plus one narrow read of quality metrics through a port.
- Keep the stored parameters as the single source the deciders read; tuning writes only through the store's validated parameter writes (`commitTuning`, which refuses what `saveParameters` / `saveTierParameters` refuse).

**Non-Goals:**
- No change to how a decision maps a score to a level or tier.
- No UI. #58 consumes the reads.
- No work brief in the request (#171).
- No tuning of the rules fallback window, timeouts, the effort ceiling, fix round 5 or the milestone list.

## Decisions

### 1. Trigger: a subscriber to `decider.decided`, one serialised step

The tuning service subscribes to `decider.decided` for `session` and `effort` decisions. For each event it enqueues one step over the three modes on a queue of its own (not the `serial` queue that `reserveStart` uses, so a slow usage read never delays a decision) and returns at once; `idle()` lets tests await the queue. Each step runs in a span `deciders.tune`. The event carries no mode, so a step reads each mode's data (a fixed number of queries per mode).
- Why an event, not a call inside `recordAndPublish`: a tuning failure must never fail a decision, and the bus already isolates handler failures.
- Why per decision, not a timer: cooldowns are counted in samples, so a step only has work when a sample arrives.

A step (at most one waits in the queue; further events while one waits are coalesced, since a step always reads the latest data):
1. reads the data of each mode, and the quality signals only when a lowering is due or a revert is to be checked;
2. computes candidates for every parameter of every mode;
3. records state changes (pending, cleared pending, drift, refused tied set) for any parameter and applies at most one value change across all of them, ranked: a due revert first, then the eligible cut set furthest out of band (effort before tier, then `budget`, `standard`, `premium` on a tie), then `lowerMargin`;
4. stores the value change, its history entries and the states in one store transaction (`commitTuning`, which validates parameters exactly as `saveParameters` / `saveTierParameters`), then publishes `decider.tuned`.

### 2. Recorded decisions gain `mode`, `role` and `milestone_kind`

`decider_decisions` gains three nullable columns:
- `mode` (from `DecisionContext.mode`);
- `role` (the session request's `role`);
- `milestone_kind` (`phase`, `gate` or `answer`, from `DecisionContext.milestone`).

`mode` lets the window be one indexed query (`decider_decisions_tuning` on `(mode, occurred_at)`) instead of a scan of JSON. `role` feeds the overview's mix per role. `milestone_kind` marks phase boundaries for effort sampling.

Alternative considered: deriving mode from `effort.params.mode` in JSON. Rejected because it cannot be indexed and its number of reads grows with rows.

The project has never run, so there is no backfill.

### 3. Windows built in the domain from one read

`DeciderStore.listTuningDecisions(mode, limit)` returns, in time order and two queries (the second a subquery on the first, served by a new index on `(session_id, occurred_at)`, so no bound parameter list), the latest `limit` session decisions of a mode and every effort decision of those sessions; a step passes `window`. Reading session decisions by their own limit means milestone-heavy sessions cannot crowd the tier window. The pure functions `tierSamples` and `effortSamples` turn them into samples and keep the latest `window`.

**Tier sample.** One per session decision with a tier score and an entry other than `rules`, plus the rules decisions after `empty-tier` that carry `answeredBy` and a score. It carries the score, whether `frontier` was offered, the role and the instant.

**Effort sample.** One per (session, phase segment).
- Segment 0 starts at creation. Each `phase` milestone starts the next segment.
- The sample of a segment is the score of the first scored milestone decision in it.
- When segment 0 has no scored milestone, its sample is the creation score.
- A later segment without a scored milestone has no sample.
- "Scored" means the entry is not `rules` and the score is present.
- Subagents have no milestones, so their sample is always the creation score.

The sample's instant is that of the decision it comes from. This lets cooldowns count samples after an instant.

### 4. Position rule reused from `decider-rules`

`packages/decider` exports `quantileAt` and `frontierCut` unchanged. Tuning computes new cuts from cumulative target shares:
- **Effort:** `lowMax` = q(low), `mediumMax` = q(low+medium), `highMax` = q(low+medium+high).
- **Tier:**
  - `basicMax` = q(basic), or none when basic is 0;
  - `broadMax` = q(basic+broad);
  - `frontierMin` = `frontierCut` with the frontier share as the cap, over the frontier-offered samples only.

When fewer than `minWindow` samples were offered frontier, `frontierMin` keeps its stored value. `quantileAt` / `frontierCut` return ±Infinity for an unreachable cut; tuning maps it to an absent key. Cuts are rounded to 3 decimals. A computed set that `validate*Parameters` refuses (for example equal cuts from tied scores) is not stored: it is recorded as refused (logged once per window content) and the next-ranked set is tried.

### 5. Band, direction and the lowering gate

- **Realised mix:** the window's scores mapped through the current cuts, using the same `tierOf` and effort mapping without margin. The frontier share is measured over frontier-offered samples.
- **Out of band:** some level's share differs from its target by more than `band` points, or the frontier share exceeds its target by more than `frontierBand`.
- **Direction:** compare the window's mean rank under the new cuts with the mean rank under the current ones. Higher means raising spending; anything else is lowering.
- **Raising:** applied at once.
- **Lowering:** first stored as pending with its instant. It is applied at a later step only when all of these hold:
  - at least `cooldown` samples have arrived since the pending instant;
  - the window is still out of band in the lowering direction;
  - the quality guard holds.

  Any in-band step clears the pending lowering.

**Quality guard.** For each adjacent pair of levels where the new cuts move share to the lower level:
- the first-attempt green rate at the lower level is at least the higher level's rate minus `qualityGap` points;
- both levels have at least `minUnits` units, and too few units means the guard does not hold;
- the lower level's rounds per unit are at most the higher level's plus `roundsGap`.

For effort, the share of segment-0 creation samples whose next milestone level is higher must also be at most `raisedMax`.

A guard that does not hold keeps the lowering pending and records why in the overview. Noise can then only keep spending, never cut it.

**Quality spans.** The guard reads quality from the window's oldest sample to now; a revert check reads it from the change's instant to now. A due lowering blocked by the guard, or skipped because the quality read failed, is re-checked only after another `cooldown` samples (its pending instant moves on), so neither reads quality on every decision. A revert check whose groups have fewer than `minUnits` units keeps the change and stays awaiting. The overview shows a cut set inside its cooldown as blocked with reason `cooldown: <n> samples left`.

**Revert.** At the first step at least `cooldown` samples after an applied lowering, the guard metrics are compared with the snapshot recorded at the change. A drop of the lower level's green rate by more than `qualityGap` points, a rise of its rounds per unit by more than `roundsGap`, or a rise of the raised share above `raisedMax`, reverts to the previous value with cause `revert`. The revert sets `lastChangeAt`, so the cut set waits one cooldown. A lowering whose own values changed since (owner edit, undo) is not reverted. A reverted lowering may be proposed again after the cooldown; that retry is accepted (no rejected memory for cut sets), since each attempt is guarded again.

"Two consecutive windows" in the brainstorm is built as a pending lowering re-checked after `cooldown` samples, since a window (500) is longer than the cooldown (100). Classifying by mean rank lets a change that lowers some cuts and raises others apply at once when its net effect raises spending.

### 6. Anchor and drift stop

Each computed cut must lie in [seed − `anchor`, seed + `anchor`] ∩ [0, 3]. A seed of none stays none while its target is 0.
- A set with any cut outside is never stored.
- The parameter gets the state `drift`, and the history gets one unapplied entry with cause `drift` and one display line.
- A parameter in `drift` is not tuned until an owner edit of its cuts, or an edit of the mode's targets, clears the state.

### 7. `lowerMargin`

**Flip-flop share.** Over the latest `window` effort milestone decisions of the mode with an entry other than `rules`: among consecutive triples of one session's milestone levels, the share that are A→B→A with A ≠ B. It needs `minWindow` decisions.

**Rise.** A share above `flipFlopMax` raises the margin (rounded to 2 decimals) by `marginStep`, capped at `marginMax`. The cuts are left unchanged.

**Revert.** Once `minWindow` milestone decisions arrived after the rise, their own flip-flop share (not the 500-decision window, which would be mostly older) is compared with the share at the rise; not lower reverts the rise. The margin is never lowered automatically.

### 8. Data: targets, policy, state and history

| Table | Holds |
|---|---|
| `decider_tuning_targets` | (mode, kind `effort` \| `tier`) → shares as JSON and the instant last set. Seeded: effort 10/30/40/20; tier `MODE_TARGETS` with `frontierCap` as frontier. |
| `decider_tuning_policy` | One JSON row, seeded: `window` 500, `minWindow` 100, `cooldown` 100, `band` 5, `frontierBand` 1, `anchor` 0.75, `qualityGap` 10, `roundsGap` 0.5, `minUnits` 20, `raisedMax` 20, `flipFlopMax` 10, `marginStep` 0.05, `marginMax` 0.3. |
| `decider_tuning_state` | (parameter, mode) → `lastChangeAt`, pending lowering (instant, reason), `drift` (reason), `awaitingCheck` (history id, instant), `rejectedMargin`, `lastRefused`. "Blocked" means `lastChangeAt` is within the cooldown. |
| `decider_tuning_history` | id, parameter, mode, cause (`tune`, `revert`, `undo`, `user`, `drift`), applied, from, to, instant, metrics snapshot, display line, `revertsId`. |

**Validation.**
- Effort targets are 4 integers in 1..97, summing to 100.
- Tier targets are integers summing to 100, with `broad` ≥ 1 and `basic` and `frontier` ≥ 0.
- Policy values must be positive, and `minWindow` ≤ `window`.
- Refusals are `invalid-targets` and `invalid-policy`, with field issues.

`seed()` writes the missing target and policy rows and never overwrites a stored row.

**Cooldown.** Counted as the samples of the parameter's window with an instant after `lastChangeAt` (the instant of its latest applied change, undo, revert or owner edit, kept in the state); a target set after that instant lifts it. The margin counts milestone decisions instead of samples. The state holds instants, never counters. A history entry stores only the parameter's own fields (`TunedValue`), and an undo or revert replaces exactly the parameter's own keys of the stored parameters (absent keys stay absent), so the cuts and the margin of one mode never overwrite each other. The state keeps the id of the latest lowering or margin rise awaiting its revert check, cleared once checked; the revert check reads quality from the change's instant on.

**Anchor bounds and rounding.** The anchor is checked before the direction; a cut whose seed is none is bounded by 0..3 only. `lowerMargin` steps are rounded to 2 decimals, and a reverted margin value is remembered in the state and not tried again until a target or owner edit of the mode. Equal cuts from tied scores are logged once per window content (the state keeps the last refused set).

### 9. Service surface (`TuningService`)

| Operation | Purpose |
|---|---|
| `step()` | Run one tuning step over all modes (used by the subscriber and by tests). |
| `undo(historyId)` | Only the latest applied change of its parameter; `not-latest` or `not-found` otherwise. Records cause `undo` and blocks the parameter. |
| `editEffortParameters(p)` / `editTierParameters(p)` | Owner edits. They save through the validated store methods, record cause `user`, clear `drift` and start a cooldown. |
| `setTargets(draft)` | Stores the mix with its instant, which lifts the cooldown and clears the pending, block and drift states of that mode and kind. |
| `setPolicy(policy)` | Replace the policy. |
| `history({ mode?, limit })` | One read. |
| `overview()` | One call with a fixed number of reads. Per mode: parameters, targets, window sizes, realised mix (tier also per role), pending, blocked and drift states. Shown metrics: rules-fallback and no-op shares, flip-flop share, raised and lowered at the next milestone, the creation-to-first-milestone score gap per role, and the `QualitySignals` per builder effort and tier, stuck count and cache losses. |

Every applied change, undo, revert, owner edit and drift entry publishes the app event `decider.tuned` with `parameter`, `mode`, `cause` and `line`.

- **Why an app event:** the parameters are global per mode, not per project, so a domain event (which requires `projectId`) does not fit.
- **Display line format:** `decider tune: <mode> <parameter> <from> → <to> (<reason>)`, with ` · undo` only for an applied `tune`, `revert` or `user` entry.

### 10. `QualitySignals` port and `usage-metrics`

The port is `QualitySignals.builderQuality({ from, to })`. It returns, per builder effort and per builder tier: units, first-attempt green rate, rounds per unit, findings per unit review and mean cost per unit. It also returns the stuck count and cache losses after an effort change per model.

- The fake is `InMemoryQualitySignals`.
- The composition root adapts `UsageReports.workflow` over all projects (no project filter) for the window's time span.
- `usage-metrics` › *Unit rounds* gains `byBuilderEffort` and `byBuilderTier` groups with `units`, using the same builder attribution as `byBuilder`.
- Findings per unit review and mean cost per unit come from the facts and records `computeWorkflowMetrics` already has.

Deviations from the brainstorm's list of shown metrics, by data availability: stuck requests are not attributed to a unit, so the stuck count is shown per span, not per tier; cache losses are shown per model (as `usage-metrics` computes them), not per effort and tier; user overrides are not recorded by any module yet, so they are not shown (a later change that records them adds them to the overview).

### 11. Package layout

| Location | Contents |
|---|---|
| `domain/tuning/` (pure) | `types.ts`, `targets.ts`, `policy.ts`, `samples.ts`, `creation.ts`, `mix.ts`, `position.ts`, `margin.ts`, `guard.ts`, `revert.ts`, `eligibility.ts`, `candidate.ts`, `margin-action.ts`, `step.ts` (`planStep` composing them into a `StepPlan`: state records plus at most one change), `line.ts` |
| `server/` | `quality-signals.ts` (port), `tuning-queue.ts`, `tuning-step.ts`, `tuning-record.ts`, `tuning-edits.ts`, `tuning-overview.ts`, `tuning.ts` (`createTuningService`, including `attach(bus)`) |
| `store/` | migrations `202612230000_deciders_tuning_columns` and `202612230001_deciders_tuning_tables`, SQLite and in-memory store methods including `commitTuning`, store contract tests extended |
| `fakes/` | `InMemoryQualitySignals` |
| `apps/web` composition | binds the service, subscribes it, adapts usage reports, seeds at start |

## Risks / Trade-offs

- [Quality metrics are not filtered by mode, because usage records have no mode] → The guard compares levels within the same span. A project mixing modes blurs it, and the guard can only block a lowering, never force one.
- [The guard rarely holds early: too few units] → By design, lowering waits for evidence. The overview shows why a lowering is pending.
- [A thin request at creation scores low (#171)] → Sampling per phase segment prefers milestone scores. The creation-to-milestone gap is shown as evidence.
- [Tied scores give equal cuts] → The set is not stored and a warning is logged. A wider window or more varied scores resolve it.
- [A step on every decision costs a few queries] → Two indexed queries per mode plus one quality read, off the decision path on the tuning queue.
- [The read is bounded by the latest `window` session decisions, scored or not, so a mode with many rules decisions has a window below `window` even when older scored data exists] → Accepted: the window then covers the same recent span for tier and effort, and the `minWindow` gate still applies. The effort window is cut to the latest `window` samples.

## Migration Plan

- Two additive migrations in the `deciders` set: three nullable columns and two indexes, then the four tuning tables.
- `seed()` fills targets and policy at app start.
- Rollback: the tuning subscriber can be left unbound and the stored parameters stay valid.

## Open Questions

None blocking. Every number is policy data.
