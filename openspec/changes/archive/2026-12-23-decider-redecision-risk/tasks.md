## 1. Contract: risk probabilities on an effort answer

Blocked by: none

- [x] 1.1 `packages/contracts/src/ports/decider/port.ts`: export `RiskProbabilities`, use it on `SessionDecision` and as an optional field of `EffortDecision` (design D1)
- [x] 1.2 `packages/contracts/src/ports/decider/validate.ts`: `validateEffortDecision` validates and returns `riskProbabilities`, with and without effort probabilities ("Effort answer carries risk probabilities", "Invalid effort risk probabilities are invalid", "Fake returns the risk probabilities of an effort answer")

## 2. Rubric version 5

Blocked by: none

- [x] 2.1 `packages/decider-system-one/src/domain/rubric.ts`: the risk instructions inspect `timeline` and `triggers` and judge the whole work; `RUBRIC_VERSION = 5` (design D3)
- [x] 2.2 `packages/decider-system-one/tests/domain/rubric.test.ts`: verbatim copy of version 4, fingerprints 1 to 4 pinned, version 5 pinned ("Version 1 is kept in the fingerprints", "Version 5 keeps the levels", "Version 5 keeps the risk anchors", "Instruction names what the decider can read", "Instruction covers the whole work")

## 3. Effort re-decision asks, applies and records risk

Blocked by: 1, 2

- [x] 3.1 `packages/decider-system-one/src/domain/wire.ts`: the effort request asks both risk questions and its answer is read into `riskProbabilities` (design D2)
- [x] 3.2 `packages/decider-system-one/src/server/effort-decision.ts`: the floor uses the risk answers of this decision (design D4)
- [x] 3.3 Service tests for the floor, low answers, threshold, no carry-over, invalid answer and the no-call case

## 4. End-to-end check through the wired app

Blocked by: 3

- [x] 4.1 `tests/web/composition/milestones.test.ts`: a `chat` trigger about authentication raises the main session to `high`, and a later one with low risk answers lowers it again (issue #227 acceptance)
- [x] 4.2 Run `task check` and fix every failure
