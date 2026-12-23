## 1. Session pool: enqueue without waiting, no delivery before the resume

Blocked by: none

- [ ] 1.1 `SessionPool.enqueue` takes a delivery option; `background` returns once the Input and trigger are stored
- [ ] 1.2 `scheduleDelivery` does nothing for a session the pool does not watch

## 2. Requests: Inputs committed as outbox effects

Blocked by: 1

- [ ] 2.1 `writeOutcome` stores one `requests.input` effect per planned Input
- [ ] 2.2 The effect handler enqueues the Input, treats a missing target as done and throws code-only errors
- [ ] 2.3 After commit only the draft is cleared
- [ ] 2.4 Wire the handler; the `RequestInputs` adapter enqueues with `background` delivery
- [ ] 2.5 Composition test: an answer survives a stop right after its commit
- [ ] 2.6 Update the answer Input row of `docs/design/workbench/30-platform.md` §7

## 3. Units: recovery of missed answers

Blocked by: 2

- [ ] 3.1 Repository read of the requests `units` waits for
- [ ] 3.2 `RequestAnswers` port, its fake and one function that applies an outcome
- [ ] 3.3 `resumeAnswers`, the `units.resume` effect and its handler
- [ ] 3.4 The event handler falls back to the effect after a failure
- [ ] 3.5 Wire the port and the handler; run the recovery before the effects start
- [ ] 3.6 Composition tests: a missed Stuck answer, and the order at start
- [ ] 3.7 Update the budget restart row of `docs/design/workbench/30-platform.md` §7
