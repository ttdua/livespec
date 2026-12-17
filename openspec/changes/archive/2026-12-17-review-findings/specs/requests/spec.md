## ADDED Requirements

### Requirement: Finding decision requests
A `scope-decision` request MAY be about a review finding of its change: opened by the application for the change's main session as asker, citing the finding and the change as evidence, with the options `fix-here`, `new-change`, `shaping` and `skip` (`skip` requiring notes), blocking, and an idempotency key `finding:<finding id>:decision:<n>`. It SHALL follow every rule of a `scope-decision` request; the answer SHALL move the workflow through `request.answered`, and the package MUST NOT apply it to the finding itself. The orchestrator's scope-decision requests SHALL be unchanged. The service SHALL let the application withdraw one open request by id with a reason (`withdraw`), recording the reason and publishing `request.withdrawn`; an answered or withdrawn request MUST be refused with `request-closed`.

#### Scenario: Finding decision opens and answers like any scope decision
- **WHEN** a finding decision request for finding `f1` of change `c1` in `review` is opened with key `finding:f1:decision:1`, opened again with the same key, and then answered `new-change`
- **THEN** one request exists with origin `review`, asker the main session and the four options, `request.answered` with option `new-change` is published, and its `answer` Input carries trigger `answer`

#### Scenario: Application withdraws one request
- **WHEN** the application withdraws open finding decision request `r-5` with reason `finding fixed`, and then withdraws it again
- **THEN** `r-5` is withdrawn with that reason, one `request.withdrawn` is published, and the second call is `request-closed`

## MODIFIED Requirements

### Requirement: Required context
Opening a request SHALL require the ask (one non-empty line), why now, at least one evidence reference, the options (each with a unique id, a label, a consequence and an optional `requiresNotes` flag, false by default; at most one marked recommended) and what happens if not answered (whether it blocks, and what "answer later" does). Gate kinds (`shaping-review`, `define-gate`, `plan-gate`, `ship-gate`) MUST NOT take options from the caller: the application SHALL give them the single option `approve`; every other kind MUST have at least one option. A gate request MUST cite at least one evidence reference of a kind other than `change` and `session` (the spec items, units or documents it asks about), so that its content version can go stale. A request with any missing or invalid field MUST be refused with `incomplete-request` listing every missing field at once, storing nothing and publishing nothing.

#### Scenario: A request without evidence is refused
- **WHEN** a question with an ask, why now, two options with consequences and an if-not-answered, but no evidence reference, is opened
- **THEN** the result is `incomplete-request` listing `evidence`, nothing is stored and no event is published

#### Scenario: Every missing field is listed
- **WHEN** a question is opened with an empty ask, one option without a consequence and no if-not-answered
- **THEN** the result is `incomplete-request` listing the ask, the option's consequence and the if-not-answered

#### Scenario: Two recommended options are refused
- **WHEN** a question is opened with two options both marked recommended
- **THEN** the result is `incomplete-request`

#### Scenario: Gate citing only its change is refused
- **WHEN** a Define gate is opened whose only evidence is its change
- **THEN** the result is `incomplete-request` listing `evidence`

#### Scenario: Gate options come from the application
- **WHEN** a Ship gate request is opened without options
- **THEN** it is stored open with the single option `approve`

#### Scenario: Option requiring notes
- **WHEN** a scope-decision request is opened with option `skip` marked `requiresNotes`
- **THEN** it is stored with that flag, and the other options have it false

### Requirement: Gate refused with open review findings
Opening a Define gate request SHALL ask the `ReviewFindings` port for the spec review findings, and a Plan gate request for the plan review findings, of the request's change, phase and iteration; the port decides which findings count (the reviews adapter counts every iteration of the phase and reports a running review as an open finding). When that review ran and any of its findings is open, the request MUST be refused with `open-findings` listing those findings. When no such review ran, the gate MUST NOT be blocked. Approving a Define or Plan gate SHALL check the findings again and MUST be refused with `open-findings` the same way. Reading a gate request SHALL return every finding of that review with its disposition, one of `fixed`, `rejected`, `moved-to-change`, `new-change` or `needs-shaping` (a rebuttal is evidence on a finding, not a disposition).

#### Scenario: Define gate with an open finding is refused
- **WHEN** a Define gate is opened for a change whose spec review of that iteration has one closed and one open `minor` finding
- **THEN** the result is `open-findings` listing only the open finding and nothing is stored

#### Scenario: Plan gate with an open finding is refused
- **WHEN** a Plan gate is opened for a change whose plan review of that iteration has one open finding
- **THEN** the result is `open-findings` listing it and nothing is stored

#### Scenario: Plan gate without a plan review opens
- **WHEN** a Plan gate is opened for a change whose pack ran no plan review in that iteration
- **THEN** the request is open

#### Scenario: Finding opened after the gate blocks approval
- **WHEN** a Define gate is opened with every finding closed, then the fake reports a new open finding and the user approves
- **THEN** the result is `open-findings` and the request stays open

#### Scenario: Gate shows findings with dispositions
- **WHEN** a Plan gate whose plan review has two closed findings, one `fixed` and one `rejected`, is read
- **THEN** the read lists both findings with those dispositions

### Requirement: Answering a request
Answering SHALL take an option id, optional notes and inline comments, and the content version. It MUST be refused, checked in this order, with `invalid-answer` when the option id is missing, an own answer has empty text, or the chosen option requires notes and the notes are empty, `request-closed` when the request is answered or withdrawn, `awaiting-revision` after Request changes until the asker revises it, `unknown-option` for an option id the request does not have, `stale` as above, and `open-findings` for a gate as above. A recommended option MUST NOT be applied without the user's choice: there is no default answer. A question that allows an own answer SHALL accept the option id `own` with its non-empty text. "Answer later" is not an answer: it records nothing. The answer SHALL record the actor `user`. A successful answer SHALL close the round as answered, store the answer, publish `request.answered` with the request id and option id, enqueue one `answer` Input with the choice and notes to the asker, and clear the request's draft after commit; a refused answer MUST keep the draft.

#### Scenario: Answer moves the request
- **WHEN** the user answers option `a` of an open question with notes
- **THEN** it is answered with `a`, the notes and the actor `user`, `request.answered` with option `a` is published, the asker received one `answer` Input, and the draft of the request is cleared

#### Scenario: Recommended option is never preselected
- **WHEN** a question whose option `a` is recommended is answered without an option id
- **THEN** the result is `invalid-answer` and the request is still open

#### Scenario: A closed request cannot be answered again
- **WHEN** an answered question is answered again
- **THEN** the result is `request-closed`

#### Scenario: Refused answer keeps the draft
- **WHEN** an answer is refused as `stale`
- **THEN** the draft of the request is not cleared

#### Scenario: Own answer only for questions
- **WHEN** the user answers a question that allows an own answer with `own` and text "Use the socket address", and answers a Stuck request with `own`
- **THEN** the question is answered with that text, and the Stuck answer is `unknown-option`

#### Scenario: Option requiring notes needs notes
- **WHEN** the user answers option `skip`, marked `requiresNotes`, without notes, and then with notes "accepted risk"
- **THEN** the first answer is `invalid-answer` and the request stays open, and the second answers it with those notes
