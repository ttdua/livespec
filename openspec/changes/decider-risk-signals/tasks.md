## 1. Risk signals from files (decider rules)

Blocked by: none

- [x] 1.1 Extract the `data` path test of `packages/decider/src/rules/profile.ts` into one exported predicate used by both the tag inference and the signals (`decider-rules` › "Unit tags inferred from files" stays green)
- [x] 1.2 Add `RISK_SIGNALS`, `RiskSignal`, `RISK_SIGNAL_MEANINGS`, `riskSignalsOf(files)` and `knownSignals(names)` in `packages/decider/src/rules/risk.ts`, exported from `@livespec/decider` (`decider-rules` › "Risk signals from files", "Risk signal meanings")

## 2. Risk probabilities on the decider port (contracts)

Blocked by: none

- [x] 2.1 Add optional `riskProbabilities: { irreversible?: number; security?: number }` to `SessionDecision` in `packages/contracts/src/ports/decider/port.ts`
- [x] 2.2 Validate it in `validate.ts` (known keys only, finite 0..1) and return it as a copy from the scripted fake (`domain-contracts` › "Decider decisions", "Decider answer validation")

## 3. Rubric v2 and the risk wire (decider-system-one)

Blocked by: 1, 2

- [x] 3.1 Rubric version 2 in `domain/rubric.ts`: risk questions with anchored criteria and text instructions, `riskThreshold` 0.7, effort instruction inspects `riskSignals`; levels unchanged; pin the v2 fingerprint next to v1 in `rubric.test.ts` (`decider-system-one` › "Session rubric", "Session rubric levels", "Risk questions")
- [x] 3.2 Wire in `domain/wire.ts`: session and effort state send known signals as `{ signal, means }`, unknown names dropped; session requests ask `risk:irreversible` and `risk:security`; read the answers into `riskProbabilities`, invalid when present and not a noul in 0..1 (`decider-system-one` › "Request context", "Risk answers")

## 4. Risk floor and its record (decider-system-one)

Blocked by: 3

- [x] 4.1 Pure `domain/risk-floor.ts`: raise to at least `high` (upward when `high` is not offered), cause `signal` / `answer` / `signal-and-answer`, floor recorded only when the level rose (`decider-system-one` › "Risk floor")
- [x] 4.2 Apply the floor to session decisions after `effortAtCreation` in `domain/session-choice.ts`, and to effort decisions after `effortLevel` in `server/effort-decision.ts` (signals only; `noop` from the floored level); never on rules or kept outcomes (`decider-system-one` › "Valid answer is final"; `decider-tier-scoring` › "Effort at creation")
- [x] 4.3 Record the risk block inside the effort JSON (`domain/records.ts`, `store/parse-stored.ts`), score kept pre-floor; older rows parse without it; memory and SQLite store contract tests (`decider-system-one` › "Recorded decisions and events", "Risk block"; `decider-tier-scoring` › "Session decision record")

## 5. Session risk signals in the pool (session-pool)

Blocked by: 1, 4

- [x] 5.1 Add the `riskFiles(subject)` port to `SessionPoolDeps` and the testbed; derive the session's signals (implementer files, main-session inline units, none otherwise), failed read → no files and a warning (`session-pool` › "Session risk signals", "Failed risk file read")
- [x] 5.2 Send the signals in `launch-decision.ts` and mark the work risky for the request facts and the rules when any is present (`session-pool` › "Session decision")
- [x] 5.3 Send the signals in `effort-ask.ts` for every effort decision (`session-pool` › "Session risk signals")

## 6. Composition and acceptance

Blocked by: 5

- [ ] 6.1 Implement `riskFiles` in `apps/web/src/lib/server/composition/wire-sessions.ts` over the units repository (not dropped, build mode `inline`)
- [ ] 6.2 Composition test in `tests/web/composition/sessions.test.ts`: a main session of a change with an inline unit on `db/migrations/` is never decided below `high`; a copy-fix change with no signal can be decided `low` (issue #183 acceptance criteria)
- [ ] 6.3 `bun run check` green
