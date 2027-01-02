# requests Specification

## Purpose

TBD

## Requirements

### Requirement: Requests package
The workspace SHALL contain `@livespec/requests` at `packages/requests` with a root entry (domain types and rules, the requests service, ports, migrations, SQLite repository and the `request` item source), `@livespec/requests/user` (the user answer commands), `@livespec/requests/fakes` (an in-memory repository and a fake of every port) and `@livespec/requests/testing` (the repository contract suite). Its runtime dependencies MUST be only `@livespec/contracts`, `@livespec/references` (reference values and the item source type), `@livespec/store`, `kysely` and `valibot`, and it MUST NOT import `@livespec/di` or `@livespec/changes`. Modules under `packages/requests/src/domain/` MUST import only `@livespec/contracts`, the root entry of `@livespec/references` (reference values) and other domain modules and MUST NOT read the clock, generate ids or random values, or call Bun or process APIs; a repository test MUST enforce this.

#### Scenario: Entries resolve
- **WHEN** the repository tests import the root, `user`, `fakes` and `testing` entries
- **THEN** each import succeeds and the package declares no runtime dependency outside the five allowed

#### Scenario: Domain stays pure
- **WHEN** the repository guard scans `packages/requests/src/domain/`
- **THEN** it finds no other import (in particular not `@livespec/references/server`) and no use of `Date.now()`, `new Date()`, `Math.random()`, `crypto.randomUUID()`, `Bun.` or `process.`

### Requirement: Request kinds and subjects
A request SHALL have one kind of `REQUEST_KINDS` and one subject: a change (optionally one of its units) or a Shaping. A request about a change SHALL carry its origin set by the application, not by the agent: the phase id, phase kind and iteration of the change when it was asked, and optionally the unit, attempt and asking session. The caller of the service (the MCP tool layer or a composition adapter) SHALL read the origin from the change; the package does not read changes itself. A Define gate, Plan gate and Ship gate request MUST have a change subject whose origin phase kind is `specify`, `plan` and `ship` respectively, a Shaping review MUST have a Shaping subject, and a question MAY have a Shaping subject, which needs no origin phase; any other combination MUST be refused with `invalid-subject`.

#### Scenario: Plan gate outside a plan phase is refused
- **WHEN** a Plan gate request is opened for a change whose origin phase kind is `build`
- **THEN** the result is `invalid-subject` and nothing is stored

#### Scenario: Change subject without origin is refused
- **WHEN** a question about a change is opened without an origin phase
- **THEN** the result is `invalid-subject`

#### Scenario: Question about a unit
- **WHEN** a question is opened about unit `U3` of a change in `build` iteration 1, asked by session `s-1`
- **THEN** the stored request has the change and unit as subject and origin `build`, iteration 1 and session `s-1`

#### Scenario: Question about a Shaping
- **WHEN** a question with two options is opened about Shaping `s-1`, asked by session `sess-4`, without an origin phase
- **THEN** it is open with the Shaping as subject and asker `sess-4`, and `request.opened` names Shaping `s-1`

#### Scenario: Other kinds about a Shaping are refused
- **WHEN** a Stuck request and a Define gate are opened about a Shaping
- **THEN** each result is `invalid-subject` and nothing is stored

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

### Requirement: Evidence must resolve
Every evidence reference of a request SHALL be resolved through the `EvidenceResolver` port when the request is opened or revised, except when it is opened inside a caller's transaction; a reference that does not resolve MUST refuse the request with `unresolved-evidence` listing those references, storing nothing. A reference whose item changed since its referenced version SHALL count as resolved. Before resolving, opening and revising SHALL ask the port to load the references of the evidence and of the briefing claims. When every evidence reference resolves except some that have no stored copy and could not be checked because the forge cannot be read, the request MUST be refused with `evidence-unavailable` listing those, storing nothing. A claim reference that could not be checked MUST NOT refuse the request. Reading and answering a request MUST NOT load references. The caller of a request opened inside its transaction MUST cite only items it read or writes in that transaction.

#### Scenario: Unresolvable reference is refused by name
- **WHEN** a question cites one existing requirement and one unit that does not exist
- **THEN** the result is `unresolved-evidence` listing only the unit reference, and nothing is stored

#### Scenario: No resolver call inside a transaction
- **WHEN** a Stuck request citing its change is opened with `openInUnit`
- **THEN** it is stored and the evidence resolver was not called

#### Scenario: Forge down while opening
- **WHEN** a question cites issue 12, which has no stored copy, and the forge cannot be read
- **THEN** the result is `evidence-unavailable` listing `ref:issue/12@1`, and nothing is stored

#### Scenario: Missing evidence is reported first
- **WHEN** a question cites a unit that does not exist and an issue that could not be checked
- **THEN** the result is `unresolved-evidence` listing only the unit reference

#### Scenario: Answering does not load
- **WHEN** a request that cites issue 12 is read and answered
- **THEN** the port resolved its references and was not asked to load any

#### Scenario: Claim that could not be checked
- **WHEN** a question whose evidence resolves has a claim citing an issue that could not be checked
- **THEN** the request is open and the claim is `unsupported`

#### Scenario: Forge down while revising
- **WHEN** an open question is revised to cite issue 12, which has no stored copy, and the forge cannot be read
- **THEN** the result is `evidence-unavailable` and the request keeps its revision

#### Scenario: Repeated key while the forge is down
- **WHEN** a request citing issue 12 was opened with key `k1` and is opened again with `k1` while the forge cannot be read
- **THEN** the result is the stored request

### Requirement: Briefing claims linked to evidence
A request SHALL accept an optional agent briefing as a list of claims, each with its text and zero or more references. Reading a request SHALL mark each claim `supported` when it has at least one reference and every one of them resolves, and `unsupported` otherwise. An unsupported claim MUST NOT refuse the request.

#### Scenario: Claim without evidence is flagged
- **WHEN** a question with the claims "Nginx sets X-Real-IP" citing a document and "X-Forwarded-For can be spoofed" citing nothing is opened and read
- **THEN** it is open, the first claim is `supported` and the second `unsupported`

### Requirement: Opening a request
`open` MUST refuse a `shaping-review` with `owned-by-shaping` before anything else: only its Shaping opens it, through `openInUnit`, which accepts it. For every request that is not refused this way the idempotency key SHALL be checked first. A gate request MUST be refused with `gate-already-open` while a gate request of the same kind, change, phase and iteration is open. A Define or Plan gate MUST be refused with `gate-approved` when one of the same kind, change, phase and iteration was approved, because the approval froze what it covers; this is checked in the transaction that stores the request. A valid request SHALL be stored open in round 1 with revision 1 and version 1, its asking session recorded, and SHALL publish `request.opened` with the request id, kind and its change or Shaping id after commit. Opening with an idempotency key already used in the project SHALL return the stored request and publish nothing.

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

#### Scenario: Plan gate after its approval
- **WHEN** the Plan gate of `plan` iteration 1 is approved and another one is opened for iteration 1 and for iteration 2
- **THEN** the first is refused with `gate-approved` and the second opens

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

### Requirement: Only the user answers
Answer, Request changes and the user's discussion messages SHALL be offered only by the `@livespec/requests/user` entry, which records the actor `user`. The root entry MUST NOT offer a command that answers a request. A repository test MUST fail when any module under `packages/` outside `packages/requests`, or any module of `apps/web` outside the feature `remote/` and `server/` folders and the composition root, imports `@livespec/requests/user` (static, dynamic or re-export) or a path into `packages/requests/src/user`.

#### Scenario: No code path lets an agent answer
- **WHEN** the repository guard scans the workspace sources
- **THEN** only the allowed web modules import `@livespec/requests/user`, and the root entry's service has no answer, Request changes or user discuss command

#### Scenario: Agent tool import is reported
- **WHEN** the guard is given a file under `packages/mcp/src/` that imports `@livespec/requests/user`, and one under `packages/session-pool/src/` that imports `../../requests/src/user/answers.ts`
- **THEN** it reports both files

### Requirement: Answering a request
Answering SHALL take an option id, optional notes and inline comments, for a Shaping review also the reviewed proposal and for a Plan gate the edits of the plan, and the content version. It MUST be refused, checked in this order, with `invalid-answer` when the option id is missing, an own answer has empty text, the chosen option requires notes and the notes are empty, or a request other than a Shaping review or a Plan gate is given a proposal or edits, `request-closed` when the request is answered or withdrawn, `awaiting-revision` after Request changes until the asker revises it, `unknown-option` for an option id the request does not have, `stale` as above, `open-findings` for a gate as above, `gate-conditions-unmet` when a Define gate is approved while the `DefineGateConditions` port reports that its content can no longer be asked for, or a Plan gate while "Plan approval port" refuses it (with the port's code, message and reasons as details; the gate MUST stay open and the user SHALL still be able to request changes), and `shaping-refused` for a Shaping review (see "Shaping review decides its Shaping"). A recommended option MUST NOT be applied without the user's choice: there is no default answer. A question that allows an own answer SHALL accept the option id `own` with its non-empty text. "Answer later" is not an answer: it records nothing. The answer SHALL record the actor `user`. A successful answer SHALL close the round as answered, store the answer, publish `request.answered` with the request id and option id, store with the answer the outbox effect of one `answer` Input with the choice, the notes and the inline comments for the asker (see "Inputs reach the asker"), except for a Shaping review, whose approval ends the Shaping and its session and MUST store no Input, and clear the request's draft after commit; a refused answer MUST keep the draft.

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
- **WHEN** a question, a Plan gate and a Ship gate are answered with a recording `DefineGateConditions` port
- **THEN** each is answered and the port received no call

#### Scenario: Comments of an approval reach the asker
- **WHEN** an approval of a Define gate is stored with notes `Good` and the comment `Name the limit` on `Per-IP cap`, and the effects run
- **THEN** the asker received one `answer` Input holding the choice, `Good` and `Name the limit` with the label `Per-IP cap`

#### Scenario: Proposal on another kind
- **WHEN** a question is answered with a reviewed proposal
- **THEN** the result is `invalid-answer` and the question is open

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

### Requirement: Discussion does not answer
The user SHALL be able to send a discussion message on an open request; it SHALL be stored in the request's thread together with the outbox effect of one `instruction` Input (see "Inputs reach the asker") whose text holds the message first and then names the request's id and ask, so that its reader knows which request is meant; the thread SHALL hold the message alone. The session that this Input reaches when the reply is decided SHALL be able to reply, stored in the thread: the asking session (see "Revising a request"), or for a request without one the session of its change or Shaping. A reply from another session MUST be refused with `not-the-asker`. Every stored message SHALL publish `request.message-posted` with the request id and its author (`user` or `agent`) after commit; a refused one MUST publish nothing. Discussion MUST NOT change the request's state, round or revision, and discussing an answered or withdrawn request MUST be refused with `request-closed`.

#### Scenario: Discuss keeps the request open
- **WHEN** the discussion message "why not use the socket address?" is sent on an open question and the asker replies
- **THEN** the thread has both messages in order, the asker received one Input, one `request.message-posted` was published per message, with author `user` and then `agent`, and the request is open in the same round and revision

#### Scenario: Refused message publishes nothing
- **WHEN** a discussion message and a reply are sent on an answered question
- **THEN** each result is `request-closed`, and no `request.message-posted` is published

#### Scenario: Successor replies
- **WHEN** the asker `s-1` was replaced by `s-2`, and `s-2` and then `s-1` reply
- **THEN** the thread holds the reply of `s-2`, and the reply of `s-1` is refused with `not-the-asker`

#### Scenario: Discussion Input names its request
- **WHEN** the user sends `why not?` on question `r-1` with ask `Which address counts?`
- **THEN** the asker's Input holds `r-1`, `Which address counts?` and `why not?`, and the thread holds `why not?`

#### Scenario: Reply on a Shaping review
- **WHEN** the user discusses a Shaping review, which has no asker, and the Shaping's session and then a session of another Shaping reply
- **THEN** the thread holds the first reply, and the second is refused with `not-the-asker`

### Requirement: Inputs reach the asker
Every Input a command creates SHALL be stored with the command, in the same transaction, as one outbox effect `requests.input`, so that a stop at any moment after the commit still enqueues it. The effect SHALL enqueue the Input for the asking session the request has when the effect runs (see "Revising a request") with an idempotency key per request and round or message, and with its effort trigger when it has one, through the `RequestInputs` port; running it again MUST NOT add a second Input. A request without an asking session SHALL send its Inputs to the main session its change has when the effect runs, read through the `MainSessionOf` port; a request about a Shaping without an asking session SHALL send them to the newest session of that Shaping when the effect runs, read through the same port, also when that session has ended. For a request without an asking session, a closed change or Shaping has no session. When the request is gone, there is no session, or the port answers `session-not-found`, the Input SHALL be skipped, a warning logged with ids and a code only, and the effect SHALL be done. Any other failure SHALL fail the effect, so the dispatcher retries it and reports it when the retries run out; its error MUST carry a code only, never the ask, notes or message text. The outcome of the effect MUST NOT change the command's result. A scenario of this capability that observes an Input describes the state after the effects ran.

#### Scenario: Application-raised request reaches the main session
- **WHEN** a Stuck request raised by the application is answered, the change's main session is `s-9`, and the effects run
- **THEN** one `answer` Input with trigger `answer` is enqueued for `s-9`

#### Scenario: Shaping review notes reach the current session
- **WHEN** the user requests changes on a Shaping review without an asker, the Shaping's session is replaced by `sh-2`, and the effects run
- **THEN** one `answer` Input with the notes is enqueued for `sh-2`

#### Scenario: Failed enqueue keeps the answer
- **WHEN** the request inputs fake rejects the next enqueue, the user answers a Ship gate, and the effects run again after the retry delay
- **THEN** the request is answered, the asker received one `answer` Input, and the stored error of the first attempt names a code and no answer text

#### Scenario: Input is committed with the command
- **WHEN** the user answers one question, requests changes on another and sends a discussion message on a third, and no effect has run
- **THEN** each command stored exactly one pending `requests.input` effect and no Input is enqueued; after the effects run, the asker received the three Inputs

#### Scenario: Repeated effect adds no second Input
- **WHEN** the effect of an answer runs, is interrupted before it is marked done, and runs again
- **THEN** the asker received one `answer` Input

#### Scenario: Missing session ends the effect
- **WHEN** a request without an asker and without a main session is answered, another is answered whose asker the port does not know, and the effects run
- **THEN** both effects are done, and one warning per request names its id and a code

#### Scenario: Removed request ends the effect
- **WHEN** an effect runs whose request is no longer stored
- **THEN** it is done, and one warning names the request id and a code

#### Scenario: Failure text stays out of the outbox
- **WHEN** the inputs port, the main session lookup or the request read throws an error whose text holds the answer
- **THEN** the effect fails, and its stored error holds a code and none of that text

#### Scenario: Refused command stores no effect
- **WHEN** an answer is refused as `stale`
- **THEN** no effect is stored

#### Scenario: Answer reaches the successor
- **WHEN** session `s-1` asked a question, was replaced by `s-2`, the user answers and the effects run
- **THEN** `s-2` received one `answer` Input and `s-1` none

#### Scenario: Asker replaced while the answer is on its way
- **WHEN** the user answers, the asker `s-1` is replaced by `s-2` before the effect runs, and the effect runs twice
- **THEN** `s-2` received the `answer` Input once, with its effort trigger

### Requirement: Withdrawal
The package SHALL subscribe to `change.abandoned` and `change.merged` and withdraw every open request of that change, recording the reason and publishing `request.withdrawn`. Withdrawal MUST NOT be an answer, and a withdrawn request MUST refuse answers with `request-closed`.

#### Scenario: Abandoned change withdraws its requests
- **WHEN** `change.abandoned` is published for a change with one open question and one answered gate
- **THEN** the question is withdrawn, one `request.withdrawn` is published, and the gate is unchanged

#### Scenario: A request awaiting revision is withdrawn too
- **WHEN** `change.abandoned` is published for a change whose Define gate awaits a revision after Request changes
- **THEN** the gate is withdrawn

#### Scenario: Merged change withdraws its requests
- **WHEN** `change.merged` is published for a change with one open question
- **THEN** the question is withdrawn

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

### Requirement: Gate and Stuck queries for changes
The service SHALL report a gate approved for a change, phase and iteration only when a gate request with that origin is answered `approve`, and a phase iteration escalated when a Plan gate request with that origin exists in any state. The package SHALL raise the Stuck request of the change-iterations cap inside the caller's transaction (see "Request writes inside a caller's transaction"), idempotently per change and iteration count while the newest one is open or answered `continue`, and as a new request once it was answered `stop` or withdrawn, from the change's origin, the iteration count and the return reason given by the caller, with the ask naming the cap, the reason as why now, the change as evidence, the options `continue` (allows the return) and `stop`, and blocking if not answered. The service SHALL report the newest request of a change and iteration count with its answer: `allowing` (answered `continue`), `not-allowing` (answered `stop` or withdrawn) or `pending` (open), and nothing when there is none. A Stuck request of another cause MUST NOT be reported. A withdrawn Plan gate SHALL still count as escalated for its iteration. It SHALL report, per change of a project, its open blocking requests as `open-request` status reasons with the ask as detail.

#### Scenario: Approval counts only for its iteration
- **WHEN** the Define gate of change `c1` in `define` iteration 1 is approved
- **THEN** the gate is approved for `c1`, `define`, 1 and not for iteration 2

#### Scenario: Stuck raised once
- **WHEN** the Stuck request is raised twice for change `c1` at 4 iterations and then answered `continue`
- **THEN** both raises return the same request id and its answer is `allowing`

#### Scenario: Open blocking request is a status reason
- **WHEN** change `c1` has one open blocking question and change `c2` has one open non-blocking question
- **THEN** the reasons are `open-request` for `c1` only

#### Scenario: Stuck raised again after stop
- **WHEN** the Stuck request of change `c1` at 4 iterations is answered `stop` and raised again with another reason
- **THEN** a second request with that reason is open, and it is the newest of `c1` at 4 iterations with the answer `pending`

#### Scenario: Stuck request of a unit
- **WHEN** a unit of `c1` has a Stuck request answered `continue` and the newest request of `c1` at 4 iterations is read
- **THEN** nothing is reported

### Requirement: Request reference items
The package SHALL provide an item source of kind `request` for the reference index that handles every request event that changes the request (all but `request.message-posted`) and indexes the request with its version, the ask as title, the why now and option labels as text, its state, and the open flag set while it is open.

#### Scenario: Answered request is indexed closed
- **WHEN** a question is opened and answered with the item source attached
- **THEN** the index has the request with its latest version, the ask as title and the open flag false

#### Scenario: Message leaves the index alone
- **WHEN** a discussion message is stored on an indexed question
- **THEN** the index entry of the question is unchanged

### Requirement: Requests are stored and traced
Requests, rounds and thread messages SHALL be stored in the module `requests` tables of the app store, every write SHALL use optimistic concurrency on the request version (a write that loses the race is re-decided once on the stored request), and events SHALL be published after commit. Every command and read SHALL run in a span `requests.<name>` with the request or project id, and refusals SHALL set `error.code`. Logs MUST carry ids and codes only, never the ask, notes or message text. The SQLite repository and the in-memory repository SHALL pass the same repository contract suite.

#### Scenario: Concurrent answers
- **WHEN** two answers to the same open request are submitted at once with the current content version
- **THEN** exactly one succeeds, the other is `request-closed`, and one `request.answered` is published

#### Scenario: Repositories pass the contract
- **WHEN** `task test:unit` runs
- **THEN** the repository contract suite passes against the SQLite and in-memory repositories

### Requirement: Gate decision milestone
The domain SHALL plan the `answer` Input of an answer on a `define-gate`, `plan-gate` or `ship-gate` request and of a Request changes on any gate request (`shaping-review` included) with the effort trigger `gate` and id `request:<request id>:round:<round>`, the round being the one answered or closed. The trigger MUST NOT change the Input's class, key or text.

#### Scenario: Gate answer carries gate
- **WHEN** the user approves round 2 of a Define gate `r-1`
- **THEN** the asker received one `answer` Input with trigger `gate` `request:r-1:round:2`

#### Scenario: Request changes on a gate carries gate
- **WHEN** the user requests changes on round 1 of a Plan gate `r-2`
- **THEN** the asker received one `answer` Input with trigger `gate` `request:r-2:round:1`

#### Scenario: Each round of a gate is its own milestone
- **WHEN** the user requests changes on round 1 of a Ship gate `r-5`, the asker revises it, and the user approves round 2
- **THEN** the asker received two `answer` Inputs with triggers `gate` `request:r-5:round:1` and `gate` `request:r-5:round:2`

#### Scenario: Shaping review answer carries gate
- **WHEN** the user requests changes on Shaping review `r-6`, whose Shaping's session is `sh-1`, and approves Shaping review `r-7`, whose Shaping's session is `sh-2`
- **THEN** `sh-1` received one `answer` Input with trigger `gate` `request:r-6:round:1`, and `sh-2` received none

### Requirement: Stuck and scope answer milestone
The domain SHALL plan the `answer` Input of an answer to a `stuck` or `scope-decision` request with the effort trigger `answer` and id `request:<request id>:answer`. The answer of a `question`, `amendment` or `new-dependency` request and every discussion message MUST carry no trigger.

#### Scenario: Stuck and scope answers carry answer
- **WHEN** the user answers Stuck request `r-3` and scope-decision request `r-4`
- **THEN** their `answer` Inputs carry trigger `answer` with ids `request:r-3:answer` and `request:r-4:answer`

#### Scenario: Questions and discussion carry no trigger
- **WHEN** the user answers a question and sends a discussion message on an amendment
- **THEN** neither Input carries a trigger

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

### Requirement: Request writes inside a caller's transaction
The package SHALL export `openInUnit(deps, unit, input)` and, for the change-iterations cap, `raiseIterationStuckInUnit(deps, unit, cap)`, which open a request through a caller's unit of work of `@livespec/store`, with the validation, refusals and idempotency key of "Opening a request". They MUST read and write only through that unit and record `request.opened` on it for the caller to publish after commit. A refusal MUST have written nothing.

#### Scenario: Request rolls back with the caller
- **WHEN** a caller's unit opens a Stuck request with `openInUnit` and then throws
- **THEN** no request is stored and no `request.opened` is published

#### Scenario: Committed request publishes through the caller
- **WHEN** a caller's unit opens a Stuck request with `openInUnit` and commits, and the caller publishes the unit's events
- **THEN** the request is open in round 1, and one `request.opened` with its id is published

#### Scenario: Same key inside a unit returns the stored request
- **WHEN** `openInUnit` is called with a key already used in the project
- **THEN** it returns the stored request, and the unit has no new request and no event

#### Scenario: Incomplete request is refused inside a unit
- **WHEN** `openInUnit` is called with a Stuck request without evidence and the caller commits
- **THEN** the result is `incomplete-request` and nothing is stored

### Requirement: Gates are not opened inside a caller's transaction
A gate needs the evidence and review findings checks, which cannot run inside a transaction. A Shaping review has no review findings and cites only the Shaping its caller writes in that transaction, so `openInUnit` SHALL accept it. `openInUnit` MUST reject every other gate kind by throwing, so that the caller's transaction rolls back.

#### Scenario: Gate kinds are rejected
- **WHEN** a caller's unit opens a Define gate with `openInUnit`
- **THEN** the call throws and nothing of the caller's unit is stored

#### Scenario: Shaping review opens inside a unit
- **WHEN** a caller's unit opens a Shaping review citing its Shaping with `openInUnit` and commits
- **THEN** it is open in round 1 with the single option `approve`, and the unit holds one `request.opened` naming the Shaping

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

### Requirement: Withdrawal inside a caller's transaction
The package SHALL export `withdrawInUnit(deps, unit, id, reason)`, which withdraws an open request through a caller's unit of work, reading and writing only through that unit and recording `request.withdrawn` on it for the caller to publish after commit. For a request that is closed or not stored it SHALL do nothing.

#### Scenario: Withdrawal commits with the caller
- **WHEN** a caller's unit withdraws an open Shaping review with reason `not needed` and commits, and another caller's unit withdraws an open question and then throws
- **THEN** the review is withdrawn with that reason and its unit holds one `request.withdrawn`, and the question is still open

#### Scenario: Closed or unknown request
- **WHEN** a caller's unit withdraws an answered request and an id that is not stored
- **THEN** nothing is written, no event is recorded and no call throws

### Requirement: Gate state read
The service SHALL report the gate of a change, phase and iteration as `none`, `waiting`, `awaiting-revision` or `approved`, with the request id for every state but `none`: `approved` when one with that origin was answered `approve`, else the state of the open one. A withdrawn gate SHALL count as `none`. The package SHALL export the approval read for a caller's unit of work, reading only through that unit.

#### Scenario: State through a gate's life
- **WHEN** a Define gate is opened, the user requests changes, the asker revises it and the user approves
- **THEN** its state reads `waiting`, `awaiting-revision`, `waiting` and `approved`, each with the same request id

#### Scenario: Withdrawn gate
- **WHEN** the only gate of `define` iteration 1 is withdrawn
- **THEN** its state is `none`

#### Scenario: Approval read in a unit
- **WHEN** a caller's unit reads the approval of an approved gate and of another iteration
- **THEN** it reads true and false

### Requirement: An answer is checked where it is stored
An answer SHALL read the request, the current versions of its evidence, the review findings of a Define or Plan gate, the conditions of a Define gate and the plan of a Plan gate in the transaction that stores it; a Request changes SHALL read the request and the versions of its evidence in its own. An edit is therefore either stored before the answer, which is then refused, or after it. A refusal MUST have written nothing. The commands of an agent and of the application keep their checks before the transaction.

#### Scenario: Draft edited while an approval is submitted
- **WHEN** the spec delta a Define gate cites is edited after the user's approval was sent and before it is stored
- **THEN** the result is `stale`, the gate is open in the same round, its draft is kept and no Input is stored

#### Scenario: Draft edited while Request changes is submitted
- **WHEN** the change document a Define gate cites is edited after the user's Request changes was sent and before it is stored
- **THEN** the result is `stale` and the gate does not await a revision

#### Scenario: Finding opened while an approval is submitted
- **WHEN** a review finding of a Plan gate is stored after the user's approval was sent and before it is stored
- **THEN** the result is `open-findings` and the gate is open

#### Scenario: Plan written while an approval is submitted
- **WHEN** the plan a Plan gate cites is written again after the user's approval was sent and before it is stored
- **THEN** the result is `stale`, the gate is open and the new plan is unchanged

### Requirement: Answer units port
The user answers SHALL store every answer and Request changes but those of a Shaping review through the `AnswerUnits` port, which opens the transaction and hands the command the evidence, findings and conditions reads and the `PlanApprovals` port bound to it. A Shaping review uses `ReviewedShapings` instead.

#### Scenario: Checks run in the transaction
- **WHEN** a question, a Define gate and a Plan gate are answered over a recording `AnswerUnits` fake
- **THEN** every evidence, findings and conditions read and the plan approval of the answers happened inside its transaction

### Requirement: Inline comments
An inline comment SHALL hold a target, which names what it is about and stays the same when that is revised, a text and an optional label that a person reads. In an Input it SHALL be one line `<label> (<target>): <text>`, or `<target>: <text>` without a label. A comment stored without a label MUST stay readable.

#### Scenario: Labelled comment in an Input
- **WHEN** Request changes is stored on a Define gate with notes `Split it` and the comment `Name the limit` with target `requirement/d-1` and label `Per-IP cap`
- **THEN** the asker's Input holds `Changes requested: Split it` and the line `Per-IP cap (requirement/d-1): Name the limit`

#### Scenario: Comment stored before labels
- **WHEN** a round is read whose stored comment has only a target and a text
- **THEN** the round lists it without a label

### Requirement: Withdrawing the gates of a change
The package SHALL export the withdrawal of every open gate request of a change through a caller's unit of work, whatever its kind, phase and iteration and also when it awaits a revision, reading and writing only through that unit and recording `request.withdrawn` per gate on it. Other requests of the change MUST stay as they are.

#### Scenario: Open gate and question
- **WHEN** a change has an open Plan gate and an open question, and a caller's unit withdraws its gates and commits
- **THEN** the gate is withdrawn with the given reason, the unit holds one `request.withdrawn`, and the question is open

#### Scenario: Rolled back with the caller
- **WHEN** the caller's unit throws after the withdrawal
- **THEN** the gate is open

### Requirement: Plan approval port
For the approval of a Plan gate the answer SHALL ask the `PlanApprovals` port, bound to its transaction, to prepare the approval with the gate's change, phase and iteration and the edits of the answer. A refusal SHALL refuse the answer with `gate-conditions-unmet` and the port's code, message and reasons as details. When the answer is accepted, the port SHALL apply the edits at the time of the answer, in the same transaction, and the `answer` Input SHALL hold the lines the port gave, after the choice and before the notes. Request changes and every other kind MUST NOT ask the port.

#### Scenario: Approval with edits
- **WHEN** a Plan gate is approved with an edit of `api` and the note `Good`
- **THEN** the edit is stored with the answer, and the asker received one Input with the choice, the line of the edit and `Good`

#### Scenario: Plan that cannot be built
- **WHEN** a Plan gate is approved while the port refuses with a coverage gap
- **THEN** the result is `gate-conditions-unmet` naming the gap, the gate is open, nothing is stored, and a Request changes succeeds

#### Scenario: Edits roll back with the answer
- **WHEN** storing the answer fails after the edits were applied
- **THEN** neither the answer nor the edits are stored

#### Scenario: Request changes does not ask
- **WHEN** changes are requested on a Plan gate over a recording port
- **THEN** the port received no call
