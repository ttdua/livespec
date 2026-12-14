## 1. Contracts and shared helpers

Blocked by: none

- [x] 1.1 Add the app event `decider.tuned` (`parameter`, `mode`, `cause`, `line`) to `packages/contracts/src/events/app-catalog.ts` and `APP_EVENT_TYPES`; update the app catalog tests (domain-contracts › App event catalog)
- [x] 1.2 Export `quantileAt` and `frontierCut` from `packages/decider/src/rules/cutpoints.ts` through `packages/decider/src/index.ts`, unchanged, with a test pinning their current results

## 2. Usage metrics per builder effort and tier

Blocked by: none

- [x] 2.1 Extend `unitMetrics` in `packages/usage/src/domain/metrics/unit-rounds.ts` with `byBuilderEffort` and `byBuilderTier` groups (round-1 builder attribution), each with `units`, first-attempt green, rounds per unit, findings per unit review and mean cost per unit; `byBuilder` stays as it is; tests for the usage-metrics › Unit rounds scenarios
- [x] 2.2 Pass the `review.finished` facts and `costOf` needed by 2.1 from `computeWorkflowMetrics`; keep the existing workflow metric tests green

## 3. Decision records keep mode, role and milestone kind

Blocked by: none

- [ ] 3.1 Add `mode`, `role` and `milestoneKind` to `DecisionRecord` (`packages/decider-system-one/src/domain/records.ts`) and fill them in `server/session-record.ts` and `server/effort-record.ts` (role from the session request, milestone kind from `DecisionContext.milestone`)
- [ ] 3.2 Add migration `202612230000_deciders_tuning_columns` (`mode`, `role`, `milestone_kind` columns, indexes `decider_decisions_tuning (mode, occurred_at)` and `decider_decisions_session (session_id, occurred_at)`) in `store/migrations.ts`, `store/schema.ts`, rows and `parse-stored.ts`
- [ ] 3.3 Add `listTuningDecisions(mode, limit)` to `DeciderStore`, the SQLite store and the in-memory store, and cover it in `testing/store-contract.ts` (fixed number of queries, latest session decisions plus their effort decisions, time order)

## 4. Tuning domain: samples, mixes and cut sets

Blocked by: 1, 3

- [ ] 4.1 `domain/tuning/types.ts` (every tuning domain type), `targets.ts` and `policy.ts` (seeds, validation `invalid-targets` / `invalid-policy` with field issues); export `effortBand` and `tierCutPointsOf`
- [ ] 4.2 `domain/tuning/samples.ts` and `creation.ts`: tier samples, effort samples per (session, phase segment), creation-to-first-milestone pairs, raised and lowered shares and gap per role (decider-tuning › Tier window, Effort window per phase segment)
- [ ] 4.3 `domain/tuning/mix.ts`: realised mix, frontier share over frontier-offered samples, band check, distance, mean rank, shifted pairs, rules-fallback and no-op shares (› Realised mix and band)
- [ ] 4.4 `domain/tuning/position.ts`: new effort and tier cut sets from the position rule, `frontierMin` kept below `minWindow` frontier-offered samples, anchor bounds (› New cut points by the position rule, › Anchor and drift stop)
- [ ] 4.5 `domain/tuning/margin.ts`: flip-flop share, rise with rounding, revert check over post-rise decisions (› Lowering margin tuned on flip-flops)

## 5. Tuning domain: guard and step plan

Blocked by: 4

- [ ] 5.1 `domain/tuning/guard.ts` and `revert.ts`: quality guard per pair of adjacent levels with raised share; revert checks for lowerings and margin rises against the recorded snapshot (› Quality guard on lowering, › Revert of a lowering)
- [ ] 5.2 `domain/tuning/eligibility.ts`, `candidate.ts`, `margin-action.ts` and `step.ts`: pure `planStep` returning a `StepPlan` (state records plus at most one change) with ranking, eligibility, cooldown from `lastChangeAt` and target instants, direction by mean rank, need-quality and quality-failed handling (› One change per step and cooldown, › Raising applies at once, › Lowering waits for a later look, › Minimum window)
- [ ] 5.3 `domain/tuning/line.ts`: display lines with ` · undo` only for applied `tune`, `revert` and `user` (› Display line and event)

## 6. Tuning store

Blocked by: 3, 4

- [ ] 6.1 Migration `202612230001_deciders_tuning_tables`: tables `decider_tuning_targets`, `decider_tuning_policy`, `decider_tuning_state`, `decider_tuning_history` with schema and rows
- [ ] 6.2 Store methods on `DeciderStore` (SQLite and in-memory): targets, policy, states, history read newest first in one read and by id, `commitTuning` (validated parameters, entries and states in one transaction); `seed()` writes missing target and policy rows only; store contract tests

## 7. Tuning service

Blocked by: 2, 5, 6

- [ ] 7.1 `server/quality-signals.ts`: `QualitySignals` port; `fakes/` `InMemoryQualitySignals`
- [ ] 7.2 `server/tuning-queue.ts`, `tuning-step.ts`, `tuning-record.ts`: `step()` on its own coalescing queue with span `deciders.tune`, quality read per purpose only when needed, one `commitTuning` per step, then `decider.tuned` through `publishAfterCommit`, tied-cut warning logged once
- [ ] 7.3 `server/tuning-edits.ts`: `undo`, `editEffortParameters`, `editTierParameters`, `setTargets`, `setPolicy`, `history` with their errors (› Undo, › Owner edits, › New target clears states, › Tuning policy, › Tuning history)
- [ ] 7.4 `server/tuning-overview.ts` `overview()` with a fixed number of reads: parameters, targets, windows, mixes (tier per role), states with reasons, decider shares, creation-to-milestone gap, quality signals (› Tuning overview, › Shown quality metrics)
- [ ] 7.5 `server/tuning.ts` `createTuningService` composing the above, with `attach(bus)`: subscribe to `decider.decided` (`session`, `effort`), enqueue and return, `idle()`; tests for the trigger scenarios, including a failing store read and a failing quality read
- [ ] 7.6 Export the service, port, fake and types from `server/index.ts` and `fakes/index.ts`

## 8. Composition root

Blocked by: 7

- [ ] 8.1 Bind the tuning service, a `TuningLifecycleToken` and a `QualitySignals` adapter over `UsageReports.workflow` (all projects) in `apps/web/src/lib/server/composition/wire-deciders.ts`; tokens in `tokens.ts`
- [ ] 8.2 Seed tuning data at app start next to the decider seed in `compose.ts`, subscribe at start, unsubscribe and await `idle()` on disposal before the store closes; composition tests for the composition-root › Decider tuning wiring scenarios
- [ ] 8.3 Run `bun run check`
