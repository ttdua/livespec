## MODIFIED Requirements

### Requirement: Lists for the UI
The service SHALL list the open requests of a project that do not await a revision (`listWaiting`) and every request of a change (its unit requests included), a unit or a Shaping, in every state including withdrawn (`listByItem`), each with one read of the request table and the fields a row shows (id, kind, subject, origin, ask, why now, blocking, state, round, opened time and, for an answered request, the chosen option with its label, the user's own text when they wrote one, the notes and the answer time), oldest first. Reading one request (`get`) SHALL return its content, state, rounds, thread, content version, claims with support, evidence resolutions and, for a gate, its findings, with one evidence resolution call carrying the distinct references of the evidence and the claims, and at most one findings call.

#### Scenario: Waiting list in one query
- **WHEN** a project has three open requests and one answered request and `listWaiting` is called
- **THEN** it returns the three open ones oldest first, reading the request table once

#### Scenario: Requests of a change
- **WHEN** change `c1` has an answered gate, a withdrawn question and an open question about its unit `U3`, and `listByItem` is called for `c1` and for `U3`
- **THEN** the first returns the three requests oldest first and the second only the unit question, each reading the request table once

#### Scenario: One read for the dialog
- **WHEN** a question with three evidence references (a requirement, a unit and a document) and two claims (one citing the document, one citing an issue), all resolvable by the fake resolver, is read
- **THEN** the evidence resolver is called once with the four distinct references

#### Scenario: Rows carry origin and answer
- **WHEN** the Define gate of change `c1`, asked in `define` iteration 1, is answered `approve` with notes `good`, and `listByItem` is called for `c1`
- **THEN** its row has origin phase `define` iteration 1 and the answer `approve` with its label, `good` and its time, and an open request's row has no answer

#### Scenario: Own answer in a row
- **WHEN** a question of `c1` is answered with the user's own text `use the socket address`, and `listByItem` is called
- **THEN** its row's answer holds that text
