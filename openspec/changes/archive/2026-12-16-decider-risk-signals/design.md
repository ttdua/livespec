## Context

The brainstorm fixes the scope: one derived signal (`migration`), two risk questions (`risk:irreversible`, `risk:security`), a `high` floor at creation and on re-decisions, main-session signals from its inline units, the rules told the work is risky, and the risk data recorded. This document records how.

Current state, from the code:

- `DecisionContext.riskSignals` exists and is encoded into the request `context` string (`decider-system-one/src/server/requests.ts`, `domain/context.ts`); the session wire already copies it to `state.riskSignals`, the effort wire too. Every caller passes `[]` (`session-pool/src/server/launch-decision.ts`, `effort-ask.ts`, `apps/web/.../unit-advisor.ts`).
- The rules' risk floor exists (`decider/src/rules/effort.ts`, rule `risk-floor` on `work.risky`); `Work.risky` is never set.
- The session effort comes from `effortAtCreation` (`domain/session-choice.ts`), the re-decision effort from `effortLevel` (`server/effort-decision.ts`); both store an `effort` JSON block on the record (`domain/records.ts`, column `decider_decisions.effort`).
- Rubric version 1 is pinned by a fingerprint test (`domain/rubric.test.ts`).
- Units carry `contract.files`, `classification.buildMode` and `dropped`; `UnitRepository.units(changeId)` reads them (`packages/units`). The units module is bound after the session pool in `apps/web/.../wire.ts`, but bindings are lazy singletons.

## Goals / Non-Goals

**Goals:**
- A session whose work touches a migration is never decided below `high`, by the decider, by a re-decision, or by the rules.
- The decider is asked about irreversibility and security on what it can read, and its answer can raise effort.
- Every floor applied is visible in the decision record.

**Non-Goals:**
- Other derived signals, a user risky flag, `risk:ambiguous`, needs (#182), risk in build-mode decisions, tuning on risk data, a stored threshold.
- Risk questions in effort re-decision requests (#184 owns that request's content).
- Opening implementer sessions (#43); the derivation is ready for them.

## Decisions

1. **Signals are a pure function in `@livespec/decider`.** `riskSignalsOf(files): readonly RiskSignal[]` with `RISK_SIGNALS = ["migration"]`, `RISK_SIGNAL_MEANINGS` and `knownSignals(names)` (drops unknown names; used by the wire and the floor). It reuses the same path test as the `data` tag inference (`.sql` or a `migrations` path segment), extracted as one predicate so the two cannot drift. Why here: the rules already own file inference, and both the pool and future openers (#43) call it. Alternative: derive inside `decider-system-one`: rejected, the decider module must not know unit files.

2. **What the decider receives.** `state.riskSignals` becomes a list of `{ signal, means }` objects built at the wire from the signal names in the context; the context string still carries names only, so stored contexts and the decoder keep their shape. The matched paths are never sent. `facts.files` is unchanged.

3. **Main-session signals through a pool port.** `SessionPoolDeps.riskFiles(subject): Promise<readonly string[]>` returns, for a change subject, the files of the change's units that are not dropped and whose build mode is `inline`; for a Shaping, `[]`. The composition implements it over `UnitRepository.units` (one read), resolved lazily from the units binding. For an implementer work the files come from the work itself (`work.files`). Signals are computed by the pool at each launch decision and each effort ask, never stored on the session, so a plan amendment is seen at the next decision. Alternative: store signals on the session at open: rejected, the plan does not exist yet at Start. A failed read logs a warning and counts as no files (a missing signal must not block a launch); the decider's own risk answers still apply.

4. **Rules see risk.** The pool computes the signals once per decision and uses `withRisk(work, signals)` (`{ ...work, risky: true }` when a signal is present) for both the request facts and the rules thunk, so `facts.risky` and `decider-rules` › *Effort adjustments* agree. `work.risky` already set stays.

5. **Floor is a pure domain step.** `riskFloor({ level, offered, signals, risk, threshold }): { level, floor?: RiskFloor }` in `decider-system-one/src/domain/risk-floor.ts`. Raises to `high` when the level ranks below `high` and any signal is present or any risk probability is above the threshold; when `high` is not offered, the nearest offered level at or above `high`, else the highest offered. It runs after the cut-point mapping (and after the lowering check on re-decisions), so a floored level is never treated as a lowering. Cause is `signal`, `answer` or `signal-and-answer`; a `floor` entry is recorded only when the level actually rose. Not applied to `rules` decisions (they have their own floor) nor to a `kept` outcome. Only names in `RISK_SIGNALS` count: a context may hold other strings (older tests use `touches-auth`); they are dropped at the wire and never floor. On an effort decision the floor runs before `noop` is computed, so a floor back to the current level is a no-op. Stored `risk.signals` are read leniently (any string), so retiring a signal later never makes an old row corrupt.

6. **Threshold is a rubric constant.** `SESSION_RUBRIC.riskThreshold = 0.7` (version 2). Strictly above, like the pi-jev-pilot floor whose value it takes as a starting point. Not stored: tuning never moves it; changing it is a rubric version bump, recorded per decision.

7. **Risk questions on the wire.** Two noul questions keyed `risk:irreversible` and `risk:security` with structured anchored criteria (`true` / `false` texts) and an instruction that states: the decider sees descriptions, signals and path names only, never file contents; answer from what the work says it changes; with no description of the change, answer low. The noul instruction stays a text (`NoulQuestion.instructions: string`, as the wire type and System One expect); it names the fields and the focus in prose. They are sent only on session requests. Answers are read into `SessionDecision.riskProbabilities: { irreversible?: number; security?: number }`; a present answer outside 0 to 1 or of another type makes the answer invalid; an absent one is accepted as no answer (an older entry keeps working).

8. **Effort instruction v2.** The effort instruction adds `riskSignals` to the fields to inspect. The effort anchors are unchanged (the `high` anchor already names data and security).

9. **Record shape without a migration.** The stored `effort` JSON gains an optional `risk` block: `{ signals, probabilities?, threshold, floor?: { from, cause } }`. `effort.level` stays the level applied (after the floor). Older rows parse without it. The mix and creation-pair windows read `effort.score` and map it through the cut points themselves (`tuning/creation.ts`, `effortBand`), so the floor does not skew them. The flip-flop share (`tuning/margin.ts`) reads `effort.level`, the floored level; it is left unchanged (tuning does not read risk data, per the brainstorm): a floored session holding `high` adds non-flip triples, which slightly dilutes the share, accepted.

10. **Effort re-decisions.** `effort-ask.ts` computes the signals like the launch and passes them in `DecisionContext.riskSignals`; `server/effort-decision.ts` applies the floor with the signals only (no risk answers on that request). A batch whose every entry failed keeps the current level, unchanged.

11. **Build-mode decisions are untouched.** `apps/web/.../unit-advisor.ts` keeps `riskSignals: []`: risk does not decide inline vs subagent.

## Risks / Trade-offs

- [The `migration` path rule misses a migration elsewhere (`db/schema.ts` edited by hand)] → the `risk:irreversible` question covers what the description says; the rule stays exact rather than broad.
- [Main session floored for the whole build because one inline unit is a migration] → accepted: the main session builds that unit; signals are recomputed per decision, so a dropped or re-planned unit stops the floor.
- [Floor raises cost in `budget` mode] → only for work with a signal or a confident risk answer; recorded with its cause, so its share is measurable.
- [A noisy decider answers high risk for everything] → the threshold is high (0.7) and visible per decision; a later rubric version can raise it.
- [Rubric version 2 resets the tuning windows] → `decider-tuning` counts only samples asked under the current rubric version, so both windows restart empty and the cut sets hold their stored values until `minWindow` new samples exist. Accepted: the effort instruction changed (it now inspects `riskSignals`), so v1 effort scores are not comparable; the tier window restarts too, which only delays tuning. No production data yet depends on it.
- [A floor from a risk answer at creation is not carried to re-decisions] → accepted: re-decision requests are #184's; a signal-driven floor, the case the acceptance criteria name, holds on every re-decision.
- [Rules can stay below `high` on a model that does not offer `high`] → the rules clamp picks the highest offered level at or below the target (`decider-rules` › *Effort clamp to the model*). Accepted: only on the all-entries-failed path and on models without `high`; changing the rules clamp is out of scope.
- [Lazy cross-module resolve (pool → units)] → covered by a composition test that launches a main session with a planned migration unit.

## Migration Plan

No schema migration. Rubric version 2 is recorded on new session decisions; older ones keep version 1, and tuning already compares per rubric version. Rollback is a code revert; recorded `risk` blocks are ignored by older code.

## Open Questions

None.
