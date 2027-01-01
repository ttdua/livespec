## ADDED Requirements

### Requirement: An answer is checked where it is stored
An answer SHALL read the request, the current versions of its evidence, the review findings of a Define or Plan gate and the conditions of a Define gate in the transaction that stores it; a Request changes SHALL read the request and the versions of its evidence in its own. An edit is therefore either stored before the answer, which is then refused, or after it. A refusal MUST have written nothing. The commands of an agent and of the application keep their checks before the transaction.

#### Scenario: Draft edited while an approval is submitted
- **WHEN** the spec delta a Define gate cites is edited after the user's approval was sent and before it is stored
- **THEN** the result is `stale`, the gate is open in the same round, its draft is kept and no Input is stored

#### Scenario: Draft edited while Request changes is submitted
- **WHEN** the change document a Define gate cites is edited after the user's Request changes was sent and before it is stored
- **THEN** the result is `stale` and the gate does not await a revision

#### Scenario: Finding opened while an approval is submitted
- **WHEN** a review finding of a Plan gate is stored after the user's approval was sent and before it is stored
- **THEN** the result is `open-findings` and the gate is open

### Requirement: Answer units port
The user answers SHALL store every answer and Request changes but those of a Shaping review through the `AnswerUnits` port, which opens the transaction and hands the command the evidence, findings and conditions reads bound to it. A Shaping review uses `ReviewedShapings` instead.

#### Scenario: Checks run in the transaction
- **WHEN** a question, a Define gate and a Plan gate are answered over a recording `AnswerUnits` fake
- **THEN** every evidence, findings and conditions read of the answers happened inside its transaction

### Requirement: Inline comments
An inline comment SHALL hold a target, which names what it is about and stays the same when that is revised, a text and an optional label that a person reads. In an Input it SHALL be one line `<label> (<target>): <text>`, or `<target>: <text>` without a label. A comment stored without a label MUST stay readable.

#### Scenario: Labelled comment in an Input
- **WHEN** Request changes is stored on a Define gate with notes `Split it` and the comment `Name the limit` with target `requirement/d-1` and label `Per-IP cap`
- **THEN** the asker's Input holds `Changes requested: Split it` and the line `Per-IP cap (requirement/d-1): Name the limit`

#### Scenario: Comment stored before labels
- **WHEN** a round is read whose stored comment has only a target and a text
- **THEN** the round lists it without a label

## MODIFIED Requirements

### Requirement: Opening a request
`open` MUST refuse a `shaping-review` with `owned-by-shaping` before anything else: only its Shaping opens it, through `openInUnit`, which accepts it. For every request that is not refused this way the idempotency key SHALL be checked first. A gate request MUST be refused with `gate-already-open` while a gate request of the same kind, change, phase and iteration is open. A Define gate MUST be refused with `gate-approved` when one of the same change, phase and iteration was approved, because the approval froze what it covers; this is checked in the transaction that stores the request. A valid request SHALL be stored open in round 1 with revision 1 and version 1, its asking session recorded, and SHALL publish `request.opened` with the request id, kind and its change or Shaping id after commit. Opening with an idempotency key already used in the project SHALL return the stored request and publish nothing.

#### Scenario: One gate per phase iteration
- **WHEN** a Define gate is open for change `c1`, `define`, iteration 1 and another Define gate with the same origin is opened
- **THEN** the result is `gate-already-open` with the open request's id; after the first is withdrawn, a new one for iteration 1 opens

#### Scenario: Open publishes the event
- **WHEN** a valid question about change `c1` is opened
- **THEN** it is open in round 1, and one `request.opened` with its id, kind `question` and change `c1` is published

#### Scenario: Same key returns the same request
- **WHEN** the same request is opened twice with the key `k1`
- **THEN** both results carry the same id and one `request.opened` is published

#### Scenario: Define gate after its approval
- **WHEN** the Define gate of `define` iteration 1 is approved and another one is opened for iteration 1 and for iteration 2
- **THEN** the first is refused with `gate-approved` and the second opens

#### Scenario: Second Ship gate
- **WHEN** the Ship gate of `ship` iteration 1 is approved and another one is opened for iteration 1
- **THEN** it is open

#### Scenario: Shaping review is not opened by the service
- **WHEN** a valid Shaping review about Shaping `s-1` is given to `open`, once without a key and once with the key of a stored review
- **THEN** both results are `owned-by-shaping`, nothing is stored and no event is published

### Requirement: Content version and staleness
Reading a request SHALL return its content version, derived from the request's revision and the current version of each evidence item in content order, except evidence of kind `change` or `session`, whose versions move with every recorded step and MUST NOT count. An answer or a Request changes MUST carry the content version the user saw and MUST be refused with `stale` when it differs from the content version recomputed in the transaction that stores it, changing nothing.

#### Scenario: An answer against a stale version is refused
- **WHEN** the user reads a question, the requirement it cites is edited to a new version, and the user answers with the content version read before
- **THEN** the result is `stale` and the request is still open

#### Scenario: Gate goes stale when its spec changes
- **WHEN** the user reads a Define gate citing its change and a requirement, the requirement is edited to a new version, and the user approves with the content version read before
- **THEN** the result is `stale`

#### Scenario: Change steps do not make a request stale
- **WHEN** the user reads a Stuck request citing its change, the change then records a step, and the user answers with the content version read before
- **THEN** the answer succeeds

#### Scenario: A revision makes earlier reads stale
- **WHEN** the user reads a question, the asker revises it and the user answers with the earlier content version
- **THEN** the result is `stale`

### Requirement: Answering a request
Answering SHALL take an option id, optional notes and inline comments, for a Shaping review also the reviewed proposal, and the content version. It MUST be refused, checked in this order, with `invalid-answer` when the option id is missing, an own answer has empty text, the chosen option requires notes and the notes are empty, or a request other than a Shaping review is given a reviewed proposal, `request-closed` when the request is answered or withdrawn, `awaiting-revision` after Request changes until the asker revises it, `unknown-option` for an option id the request does not have, `stale` as above, `open-findings` for a gate as above, `gate-conditions-unmet` when a Define gate is approved while the `DefineGateConditions` port reports that its content can no longer be asked for (with the port's code, message and reasons as details; the gate MUST stay open and the user SHALL still be able to request changes), and `shaping-refused` for a Shaping review (see "Shaping review decides its Shaping"). A recommended option MUST NOT be applied without the user's choice: there is no default answer. A question that allows an own answer SHALL accept the option id `own` with its non-empty text. "Answer later" is not an answer: it records nothing. The answer SHALL record the actor `user`. A successful answer SHALL close the round as answered, store the answer, publish `request.answered` with the request id and option id, store with the answer the outbox effect of one `answer` Input with the choice, the notes and the inline comments for the asker (see "Inputs reach the asker"), except for a Shaping review, whose approval ends the Shaping and its session and MUST store no Input, and clear the request's draft after commit; a refused answer MUST keep the draft.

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

#### Scenario: Define gate whose spec became invalid
- **WHEN** an open Define gate is approved with the current content version while the conditions port reports `invalid-docs` with one issue
- **THEN** the result is `gate-conditions-unmet` naming `invalid-docs` and the issue, the gate is still open, no Input is stored, and a Request changes succeeds

#### Scenario: Conditions of other requests
- **WHEN** a question, a Plan gate and a Ship gate are answered with a recording conditions port
- **THEN** each is answered and the port received no call

#### Scenario: Comments of an approval reach the asker
- **WHEN** an approval of a Define gate is stored with notes `Good` and the comment `Name the limit` on `Per-IP cap`, and the effects run
- **THEN** the asker received one `answer` Input holding the choice, `Good` and `Name the limit` with the label `Per-IP cap`

#### Scenario: Proposal on another kind
- **WHEN** a question is answered with a reviewed proposal
- **THEN** the result is `invalid-answer` and the question is open

### Requirement: Revising a request
The asking session SHALL be the session that holds, when the call is decided, the role of the session that asked (see `session-pool` "Role holder"); the request keeps the id of the session that asked. The asking session or the application SHALL be able to revise an open request's content; a revision from another session, one that was replaced included, MUST be refused with `not-the-asker`; a Shaping review MUST be refused with `owned-by-shaping`, whoever revises it and also when it is closed; the new content MUST pass the same required context, evidence and gate findings checks as opening. A revision of a round that is still open SHALL replace its content and raise the revision; revising an answered or withdrawn request MUST be refused with `request-closed`. Every revision SHALL publish `request.revised` with the request id, round and revision.

#### Scenario: Revision of an open round
- **WHEN** the asker revises the ask of an open question in round 1
- **THEN** it is still round 1 with revision 2 and the new ask

#### Scenario: Successor revises
- **WHEN** session `s-1` asked a question, was replaced by `s-2`, and `s-2` revises it
- **THEN** the request holds the new content with revision 2

#### Scenario: Unrelated session is refused
- **WHEN** another session of the same change, or the replaced `s-1`, revises the question
- **THEN** each result is `not-the-asker` and nothing changes

#### Scenario: Shaping review is not revised
- **WHEN** the application and a session each revise an open Shaping review
- **THEN** both results are `owned-by-shaping` and the review keeps its content and revision

### Requirement: Finding decision requests
A `scope-decision` request MAY be about a review finding of its change: opened by the application for the change's main session as asker, citing the finding and the change as evidence, with the options `fix-here`, `new-change`, `shaping` and `skip` (`skip` requiring notes), blocking, and an idempotency key `finding:<finding id>:decision:<n>`. It SHALL follow every rule of a `scope-decision` request; the answer SHALL move the workflow through `request.answered`, and the package MUST NOT apply it to the finding itself. The orchestrator's scope-decision requests SHALL be unchanged. The service SHALL let the application withdraw one open request by id with a reason (`withdraw`), recording the reason and publishing `request.withdrawn`; a Shaping review, also a closed one, MUST be refused with `owned-by-shaping`, and an answered or withdrawn request with `request-closed`.

#### Scenario: Finding decision opens and answers like any scope decision
- **WHEN** a finding decision request for finding `f1` of change `c1` in `review` is opened with key `finding:f1:decision:1`, opened again with the same key, and then answered `new-change`
- **THEN** one request exists with origin `review`, asker the main session and the four options, `request.answered` with option `new-change` is published, and its `answer` Input carries trigger `answer`

#### Scenario: Application withdraws one request
- **WHEN** the application withdraws open finding decision request `r-5` with reason `finding fixed`, and then withdraws it again
- **THEN** `r-5` is withdrawn with that reason, one `request.withdrawn` is published, and the second call is `request-closed`

#### Scenario: Shaping review is not withdrawn alone
- **WHEN** the application withdraws an open Shaping review through `withdraw`
- **THEN** the result is `owned-by-shaping`, the review is open and no event is published

### Requirement: Shaping review decides its Shaping
Answering a `shaping-review` request with `approve` SHALL approve its Shaping with the notes, the inline comments and the reviewed proposal of the answer, which the package hands on without reading it, and Request changes on it SHALL request changes on its Shaping with the notes, through the `ReviewedShapings` port, in one transaction with the request's own writes. The port SHALL open that transaction and hand the command a Shaping bound to it, with its current reference version, `approve` and `requestChanges`, each given the Shaping and the request id. The port SHALL report separately that a change can no longer get the name the user saw; the result SHALL then be `stale` with details `{ reason: "names" }`, and everything rolls back as for a refusal. The command SHALL read the request and the Shaping's version inside that transaction, compute the content version from them, and check every refusal of "Answering a request" or "Request changes and rounds" before it decides the Shaping. When the Shaping refuses, the whole transaction MUST roll back, the request MUST stay open with its draft kept, no event MUST be published, and the result SHALL be `shaping-refused` with the Shaping's message and details `{ code, details }`: the Shaping's own refusal code and, unchanged, the details of that refusal when it has any. After commit the events recorded by the Shaping SHALL be published before the request's own event.

#### Scenario: Approval decides both
- **WHEN** the user approves a Shaping review with the content version read before
- **THEN** the reviewed Shapings fake recorded one approval naming the Shaping and the request, the request is answered `approve`, and `request.answered` is the last event published

#### Scenario: Refused approval keeps the request open
- **WHEN** the user approves a Shaping review and the fake refuses with `amend-not-allowed` naming change `c-1` after writing
- **THEN** the result is `shaping-refused` with details `{ code: "amend-not-allowed", details: { changeId: "c-1" } }`, nothing the fake wrote remains, the request is open in round 1, its draft is kept, and no event is published

#### Scenario: Refused creation keeps both codes
- **WHEN** the user approves a Shaping review and the fake refuses with `change-refused` whose details are step `create:1` and code `invalid-change`
- **THEN** the result is `shaping-refused` with details `code` `change-refused` and `details` holding `create:1` and `invalid-change`

#### Scenario: Source added before the answer is stale
- **WHEN** the user reads a Shaping review, the Shaping's version rises, and the user approves with the content version read before, while the evidence resolver would still answer the earlier version
- **THEN** the result is `stale`, the fake recorded no approval, and the request is open

#### Scenario: Failed request write undoes the Shaping
- **WHEN** storing the answered request fails after the fake recorded the approval
- **THEN** the answer fails, and neither the approval nor the answer is stored

#### Scenario: Concurrent review answers
- **WHEN** an approval and a Request changes of the same Shaping review are submitted at once with the current content version
- **THEN** exactly one succeeds, the other is `request-closed`, and the fake recorded one decision

#### Scenario: Approval hands on what the user wrote
- **WHEN** a Shaping review is approved with notes `Keep the header`, one comment and a reviewed proposal
- **THEN** the reviewed Shapings fake recorded one approval with those notes, that comment and that proposal, and the stored answer holds the notes and the comment

#### Scenario: Name no longer free
- **WHEN** a Shaping review is approved and the fake reports that a shown name is taken
- **THEN** the result is `stale` with reason `names`, the request is open, its draft is kept and no event is published

### Requirement: Request changes and rounds
Request changes SHALL take non-empty notes (`invalid-answer` otherwise), optional inline comments and the content version; it MUST be refused with `request-closed` on an answered or withdrawn request, `awaiting-revision` when the round is already closed, `no-asker` on a request raised by the application (no asking session can revise it) other than a Shaping review, `stale` as above, checked in the transaction that stores it, and `shaping-refused` for a Shaping review. It SHALL close the current round with outcome `changes-requested` and the notes, publish `request.changes-requested` with the request id and round, store with the closed round the outbox effect of one `answer` Input with the notes and comments for the asker (see "Inputs reach the asker"), and clear the request's draft after commit. A Shaping review SHALL be closed by it, in the state `changes-requested` with the time: it MUST NOT await a revision, and the next brief opens a new request. A request in that state is closed: every command of this capability that refuses an answered or withdrawn request, or does nothing for it, MUST treat it the same way, except `revise` and `withdraw`, which refuse a Shaping review by its kind first. Every other request SHALL stay open and await a revision; while it awaits one it MUST NOT be listed as waiting and MUST NOT be reported as an `open-request` status reason. A revision by the asker SHALL open the next round with the new content and a new revision, publishing `request.revised`. Every round with its content and outcome SHALL remain readable.

#### Scenario: Request changes goes back to the asker
- **WHEN** the user requests changes on a Define gate with notes "Split the scenario"
- **THEN** round 1 is closed as `changes-requested` with those notes, the asker received one Input with them, and an approve before a revision is `awaiting-revision`

#### Scenario: Request changes closes a Shaping review
- **WHEN** the user requests changes on a Shaping review without an asker with notes "Split the cap"
- **THEN** the reviewed Shapings fake recorded one change request with those notes, the request is `changes-requested` with round 1 holding the notes, `request.changes-requested` is published, it is not listed as waiting, a later approve, Request changes and discussion message are each `request-closed`, and a later revision and withdrawal are each `owned-by-shaping`

#### Scenario: Revision opens the next round
- **WHEN** the asker revises the same gate
- **THEN** it is open in round 2 with revision 2, `request.revised` is published, and the read lists round 1 with its notes

#### Scenario: Request changes needs notes
- **WHEN** the user requests changes with empty notes
- **THEN** the result is `invalid-answer`

### Requirement: Required context
Opening a request SHALL require the ask (one non-empty line), why now, at least one evidence reference, the options (each with a unique id, a label, a consequence and an optional `requiresNotes` flag, false by default; at most one marked recommended) and what happens if not answered (whether it blocks, and what "answer later" does). Gate kinds (`shaping-review`, `define-gate`, `plan-gate`, `ship-gate`) MUST NOT take options from the caller: the application SHALL give them the single option `approve`; every other kind MUST have at least one option. A gate request MUST cite at least one evidence reference of a kind other than `change` and `session` (the spec items, units or documents it asks about), so that its content version can go stale. A `shaping-review` request MUST cite exactly one evidence reference, of kind `shaping`, to the Shaping that is its subject. A request with any missing or invalid field MUST be refused with `incomplete-request` listing every missing field at once, storing nothing and publishing nothing.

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

#### Scenario: Shaping review cites only its Shaping
- **WHEN** Shaping reviews about Shaping `s-1` are opened with `openInUnit` that cite `s-1`, that cite Shaping `s-2`, and that cite `s-1` and a document
- **THEN** the first is open, and the other two are `incomplete-request` listing `evidence`

#### Scenario: Gate options come from the application
- **WHEN** a Ship gate request is opened without options
- **THEN** it is stored open with the single option `approve`

#### Scenario: Option requiring notes
- **WHEN** a scope-decision request is opened with option `skip` marked `requiresNotes`
- **THEN** it is stored with that flag, and the other options have it false
