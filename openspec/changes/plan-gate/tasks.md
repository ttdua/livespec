## 1. Units: versions, edits and reasons

Blocked by: none

- [x] 1.1 A version per unit and a revision of the plan, with the migration
- [x] 1.2 Storage-free entry for the edits of a classification
- [x] 1.3 Reasons to ask for the Plan gate; no checks for an approved plan

## 2. Reads inside a caller's transaction

Blocked by: none

- [x] 2.1 Durable docs: living docs and docs with a delta
- [x] 2.2 Verify runner: runs of a change

## 3. Requests: gates and the iterations cap

Blocked by: none

- [x] 3.1 One approval per Plan gate iteration; withdrawal of a change's open gates
- [x] 3.2 Newest Stuck request of the iterations cap, asked again after `stop`
- [x] 3.3 Plan approval port in the answer's transaction

## 4. Units: the plan gate and the base runs

Blocked by: 1, 2

- [x] 4.1 Plan writes guarded in their transaction; `classify` removed
- [x] 4.2 Conditions of the gate and the approval with edits
- [x] 4.3 One message after the last base run, also after a stop

## 5. Changes: moves, cap and messages

Blocked by: 1, 3

- [x] 5.1 Moves withdraw open gates and see a revised plan and a merged dependency
- [x] 5.2 Iterations cap after `continue` and after `stop`
- [x] 5.3 Messages on Resume and after the last dependency is merged

## 6. Wiring in the app

Blocked by: 4, 5

- [x] 6.1 Plan approval, plan guard, escalation and gate withdrawal
- [x] 6.2 Messages of units and changes, with recovery at app start

## 7. Tools of the main agent

Blocked by: 6

- [x] 7.1 Details of a failed call
- [x] 7.2 `write_plan`, `next_phase`, `return_to_phase` and the Plan gate request
- [x] 7.3 Plan as a reference, status of a change, and the flow from `define` to `build`

## 8. Working skill

Blocked by: none

- [x] 8.1 The plan, its gate and the messages, prompt set version 8

## 9. Plan gate view

Blocked by: 7

- [x] 9.1 Content of the gate with its query
- [x] 9.2 Components with edits, registered for the Plan gate; refusal text; the kind without a view uses the Ship gate

## 10. Dev fixture and technical checks

Blocked by: 8, 9

- [x] 10.1 Seeds and drives for Plan gates and a request that cites a session
- [x] 10.2 Technical checks for live changes, edits, blocked approvals, request counts and the `Session` button

## 11. Journeys, documents and the full gate

Blocked by: 10

- [ ] 11.1 One replayed journey per user scenario, with recordings and the scenario and journey matrix
- [ ] 11.2 Design documents
- [ ] 11.3 Run with a real agent from an approved spec to `build`
- [ ] 11.4 Full gate and the check of every case of #457
