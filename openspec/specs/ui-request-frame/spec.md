# ui-request-frame Specification

## Purpose

The one dialog every request to the user opens in: what is asked and why, the evidence, the discussion, and the form that records the answer. It keeps an answer from being given on content the user has not read, and gives each request kind a place for its own view.

## Requirements

### Requirement: Request dialog
Every request SHALL open in the dialog kind `request`, whose id is the request id and whose breadcrumb title is the ask. Request cards and chips (also the chip of a waiting request on a timeline row), `Waiting for you` rows, related rows and deep links SHALL open it. An id that names no request SHALL show the "Not found" dialog.

#### Scenario: Request opens from the chat
- **WHEN** the user clicks the Request card `Which header is trusted?` in the chat
- **THEN** the dialog of that request opens on top of the chat and shows its ask

#### Scenario: Waiting row opens the request
- **WHEN** the user clicks the question `Which header is trusted?` in `Waiting for you` of the chat
- **THEN** the dialog of that request opens on top of the chat

#### Scenario: Unknown request
- **WHEN** a URL names a `request` dialog whose id is no request
- **THEN** the "Not found" dialog naming `request` and that id is shown

### Requirement: Request header
The dialog SHALL show, before anything else of the current round: the request kind, its subject (change or Shaping) as a chip, where it was raised (phase with its iteration above 1, unit, attempt and session, each when recorded), how long ago it was asked and whether it blocks; then the ask and why now. Internal ids MUST NOT be shown.

#### Scenario: Question header
- **WHEN** the user opens the blocking question `Which header is trusted?` of change `per-ip-cap`, raised in `build`
- **THEN** the dialog shows `Question`, a chip `per-ip-cap`, `Build`, when it was asked, `Blocking`, the ask and its why now

### Requirement: Request evidence
The dialog SHALL list every evidence reference as a reference chip, which opens its item as chips do; a session SHALL be a button that opens the session's dialog. A livespec chip SHALL say `changed` when its item changed since the request was asked, except for a change; an issue or pull request chip shows its current state, as "Forge reference chips" says. A livespec item that is not in the index SHALL show its kind in words and `not found`.

#### Scenario: Evidence opens on top
- **WHEN** the user types a note, clicks the evidence chip `Per-IP cap` and then closes the requirement's dialog
- **THEN** the requirement's dialog opened on top, and the request shows the note as it was

#### Scenario: Changed evidence is marked
- **WHEN** a question cites requirement `Per-IP cap` at version 2, the requirement is now at version 3, and the dialog is opened
- **THEN** its chip says `changed`

#### Scenario: Change evidence is not marked
- **WHEN** a question cites its change at version 4 and the change is now at version 9
- **THEN** the chip of the change does not say `changed`

#### Scenario: Cited session opens its dialog
- **WHEN** a question cites a session, and its button `Session` is clicked
- **THEN** the dialog of that session is on top, and closing it shows the question again

### Requirement: Agent briefing
The briefing SHALL be shown after the evidence in an area labelled as the agent's advice, one entry per claim with its references as chips. A claim whose support is `unsupported` SHALL be marked `unsupported`. A request without a briefing, and a kind whose own view says that it shows the briefing itself, MUST NOT show the area.

#### Scenario: Unsupported claim is marked
- **WHEN** the user opens a question whose briefing has a claim citing `Per-IP cap` and the claim `X-Forwarded-For can be spoofed` citing nothing
- **THEN** both claims are in the area labelled as advice, and only the second is marked `unsupported`

#### Scenario: View that shows the briefing itself
- **WHEN** a Shaping review with a briefing is shown
- **THEN** the area labelled as advice is not shown

### Requirement: Discussion in the dialog
The dialog SHALL show the request's discussion, oldest first, with author and time, and a message box labelled as not answering. Sending SHALL store the message for the asking agent and MUST NOT change the request or the draft answer. A blank message or one over 20000 characters MUST be refused with the reason, keeping the text. New messages SHALL appear without a reload and MUST NOT raise "Content changed". A closed request SHALL show its discussion without a message box.

#### Scenario: Message does not answer
- **WHEN** the user sends `why not use the socket address?` in the discussion of an open question
- **THEN** the message appears as `You`, the message box is empty, and the question still offers its options

#### Scenario: Reply arrives live
- **WHEN** a question is open with an option chosen, and its asker replies
- **THEN** the reply appears as `Agent` without a reload, no "Content changed" is shown, the option is still chosen and the answer can be submitted

#### Scenario: Blank message is refused
- **WHEN** a message of spaces only is submitted
- **THEN** it is refused with `Write a message first.` and nothing is stored

#### Scenario: Too long message is refused
- **WHEN** a message of 20001 characters is submitted
- **THEN** it is refused with `The message is too long.` and nothing is stored

#### Scenario: Closed request has no message box
- **WHEN** the dialog of an answered question with two messages is opened
- **THEN** both messages are shown and there is no message box

### Requirement: Answer options
An open request that does not await a revision SHALL show its options at the bottom of the dialog, always in view, each with its label and what happens if it is chosen. The recommended option SHALL be marked `recommended`. No option MUST be chosen until the user chooses one or a draft holds a choice. An option that needs notes SHALL say so. Submitting without a choice, without the text of an own answer, or without needed notes MUST send nothing and show the reason.

#### Scenario: Recommended option is not chosen
- **WHEN** the user opens a question whose option `X-Real-IP` is recommended
- **THEN** `X-Real-IP` is marked `recommended` with its consequence, and no option is chosen

#### Scenario: Submit without a choice
- **WHEN** the user submits a question without choosing an option
- **THEN** the dialog says `Choose an answer.` and the question stays open

#### Scenario: Option that needs notes
- **WHEN** the user chooses the option `Skip the check`, which needs notes, and submits without notes
- **THEN** the dialog says `This answer needs notes.` and the question stays open

### Requirement: Answering in the dialog
Submitting SHALL answer the request with the chosen option, the notes, the draft's comments, what the main view adds and the content version the dialog shows. For a kind with a main view the submit SHALL be disabled until that view shows content of that version, and the dialog SHALL say that the content is loading or could not be read. Only the user's submit answers. After an answer the dialog SHALL stay open and show it, the draft SHALL be gone, and the request SHALL leave the waiting lists without a reload.

#### Scenario: Answer a question
- **WHEN** the user opens a waiting question on its project page, chooses `X-Real-IP`, types the note `behind Nginx` and submits
- **THEN** the dialog shows the answer `X-Real-IP` with the note and no options, and the waiting badge of the project is gone

#### Scenario: Content not shown yet
- **WHEN** a Define gate is open with `Approve` chosen and the read of its spec is held back, and then fails
- **THEN** the submit is disabled in both cases, first saying that the content is loading and then that it could not be read, and it works once a later read succeeds

#### Scenario: View shows an older version
- **WHEN** a Define gate is reloaded to a new content version while its view still holds the content of the version before
- **THEN** the submit is disabled until the view shows the new version

### Requirement: Refused submit
A refused or failed submit MUST keep the choice and texts and show why.

#### Scenario: Failed submit keeps the input
- **WHEN** the submit of an answer cannot reach the server
- **THEN** the dialog says the answer was not sent, and the choice and notes are still there

#### Scenario: Open findings refuse a gate
- **WHEN** a Define gate is approved after its spec review got a new open finding
- **THEN** the answer is refused with a message that findings are still open, and the gate stays open

#### Scenario: Refused Shaping review
- **WHEN** a Shaping review is approved and the Shaping refuses the approval
- **THEN** the answer is refused with the Shaping's reason, and the review stays open

### Requirement: Submit shortcut
The answer form SHALL also submit with `Ctrl+Enter` (`Meta+Enter` on macOS), except while the focus is in another form.

#### Scenario: Submit with the keyboard
- **WHEN** the user chooses `X-Real-IP` and presses `Ctrl+Enter` in the notes
- **THEN** the dialog shows the answer `X-Real-IP`

#### Scenario: Shortcut in the message box
- **WHEN** an option is chosen and `Ctrl+Enter` is pressed in the discussion's message box
- **THEN** the request is not answered

### Requirement: Question answers
A question that allows it SHALL offer `Write my own answer` with a text field. A non-blocking question SHALL offer `Answer later` with what then happens; it SHALL close the dialog, record nothing and keep the draft. A blocking question MUST NOT offer it and SHALL say what stays blocked.

#### Scenario: Own answer
- **WHEN** the user chooses `Write my own answer`, types `Use the socket address` and submits
- **THEN** the dialog shows the answer `Use the socket address`

#### Scenario: Answer later
- **WHEN** the user types a note on a non-blocking question, clicks `Answer later` and opens the question again
- **THEN** the dialog closed, and the question is still open with the note

#### Scenario: Blocking question
- **WHEN** a blocking question whose if-not-answered is `The change waits` is shown
- **THEN** there is no `Answer later`, and `The change waits` is shown

### Requirement: Request changes in the dialog
A gate SHALL offer `Request changes` next to its options, unless it is a gate other than a Shaping review without an asking session. It needs notes and carries the draft's comments. Other kinds MUST NOT offer it. A request that awaits a revision SHALL show that it does, with the notes of the changes request, and no options, `Answer later` or `Request changes`, however it is opened; its discussion keeps the message box. A Shaping review is closed by it and SHALL show as such.

#### Scenario: Request changes on a gate
- **WHEN** the user chooses `Request changes` on a Define gate, types `Split the scenario` and submits
- **THEN** the dialog shows that it waits for a revision with the note `Split the scenario`, and offers no options

#### Scenario: Gate that awaits a revision
- **WHEN** the user opens a Define gate whose changes were requested with `Split the scenario`
- **THEN** the dialog shows that it waits for a revision with that note, offers no options, and has a message box

#### Scenario: Request changes without notes
- **WHEN** `Request changes` is chosen and submitted without notes
- **THEN** the dialog says `Say what should change.` and nothing is sent

#### Scenario: Where it is offered
- **WHEN** a question, a Ship gate without an asking session and a Shaping review without one are shown
- **THEN** only the Shaping review offers `Request changes`

### Requirement: Changed content blocks the answer
While an open dialog shows a request that can be answered, a change of the request, of an item its content version counts or of its gate's findings SHALL show "Content changed" at once and disable the answer until the user reloads. An answer, withdrawal or Request changes made elsewhere SHALL count as such a change; the user's own answer or message MUST NOT raise the banner.

#### Scenario: Evidence changes while open
- **WHEN** a question citing `Per-IP cap` is open with an option chosen, and the requirement gets a new version
- **THEN** "Content changed" is shown, the chip says `changed`, the submit is disabled, and after Reload the banner is gone, the option is still chosen and the submit works

#### Scenario: Answered in another tab
- **WHEN** a question is open in two tabs and is answered in one
- **THEN** the other shows "Content changed" with the submit disabled, and after Reload it shows the answer

#### Scenario: New finding of a gate
- **WHEN** the version of an open Define gate is read before and after its spec review gets an open finding
- **THEN** the two versions differ

#### Scenario: Own answer raises no banner
- **WHEN** a question is answered in its dialog
- **THEN** the dialog shows the answer without "Content changed"

#### Scenario: Draft of a gate changes
- **WHEN** the live version of an open Define gate is watched, and its change document and then its spec delta are edited
- **THEN** the watch reports a new version after each edit

### Requirement: Shown content waits for the reload
While "Content changed" is shown, the ask, briefing, options and rounds MUST NOT change before the reload. An evidence chip SHALL show its item's current state, so it tells what changed.

#### Scenario: Revision waits for the reload
- **WHEN** a question is open and its asker revises the ask
- **THEN** the dialog still shows the earlier ask next to "Content changed", and the new one after Reload

### Requirement: Settled requests ignore their evidence
For a request that is closed or awaits a revision, "Content changed" SHALL be shown for a change of the request itself, such as a revision, and MUST NOT be shown for one of its evidence.

#### Scenario: Closed request ignores its evidence
- **WHEN** the version of a dialog's request is read before and after the requirement it cites changes, once while the request is open and once after it was answered
- **THEN** the version differs in the first case and is the same in the second

#### Scenario: Awaited revision arrives
- **WHEN** the dialog of a gate that awaits a revision is open and its asker revises it
- **THEN** "Content changed" is shown, and after Reload the gate offers its options again in round 2

### Requirement: Submit on changed content
A submit whose content version is no longer current MUST be refused with the reason, keep the input and lead to "Content changed". A gate with an open finding MUST be refused the same way; "Content changed" then appears only when the dialog did not show that finding yet. When a revision removed the chosen option, the reason SHALL say that this answer is no longer offered. When only a shown final name is no longer free, the reason SHALL say so, "Content changed" MUST NOT appear and the view SHALL read the names again.

#### Scenario: Content changed at submit
- **WHEN** the dialog has not yet learned of a new version of the cited requirement and the answer is submitted
- **THEN** the dialog says that the content changed, the question stays open, the input is kept and "Content changed" appears

#### Scenario: Chosen option removed before the submit
- **WHEN** a revision removed the chosen option, the dialog has not learned of it, and the answer is submitted
- **THEN** the dialog says that this answer is no longer offered, and "Content changed" appears

#### Scenario: Shown name taken before the submit
- **WHEN** an approval of a Shaping review is refused because a shown name was taken
- **THEN** the dialog says that a name was taken in the meantime, no "Content changed" is shown, the input is kept, and the submit works again once the new names are shown

### Requirement: Draft answer
The choice, own answer, notes, comments and the edits of a main view SHALL be saved as the dialog draft `request:<id>` while the user edits, and restored when the dialog opens again. The form SHALL wait for the stored draft before it takes input, and SHALL work without one when it cannot be read. A stored choice the request no longer offers SHALL be dropped and the texts kept. Text too large to save SHALL be kept and marked as not saved.

#### Scenario: Draft answer survives closing
- **WHEN** the user chooses `X-Forwarded-For`, types the note `check the proxy`, closes the dialog and opens the question again
- **THEN** `X-Forwarded-For` is chosen and the note is there

#### Scenario: Option removed by a revision
- **WHEN** a draft chose an option that a revision removed, and the dialog is reloaded
- **THEN** no option is chosen and the notes are kept

#### Scenario: Draft cannot be read
- **WHEN** reading the stored draft of a question fails
- **THEN** the answer form is shown empty and an answer can be submitted

#### Scenario: Notes too large to save
- **WHEN** notes larger than the draft limit are typed
- **THEN** the notes stay in the field and the dialog says that the draft is not saved

#### Scenario: Submitted draft stays gone
- **WHEN** an answer is submitted right after a note was typed, and the draft is read after its save delay has passed
- **THEN** there is no draft

#### Scenario: Draft saved before edits existed
- **WHEN** a stored draft without edits is read
- **THEN** its choice, texts and comments are shown and there are no edits

### Requirement: Closed requests and earlier rounds
A closed request SHALL show its outcome in place of the answer form: the answer with its notes, comments and time, the notes and comments of a closing Request changes, or the reason of a withdrawal. A request that awaits a revision SHALL show the comments next to the notes. A request in a later round SHALL show its earlier rounds as a folded row at the top, each with its ask, why now, evidence, options, outcome, notes and comments. A comment SHALL be shown with its label and MUST NOT show its target.

#### Scenario: Answered request
- **WHEN** the user opens a question answered with `X-Real-IP` and the note `behind Nginx`
- **THEN** the dialog shows that answer and note, and offers no answer form

#### Scenario: Withdrawn request
- **WHEN** a question withdrawn with the reason `change abandoned` is shown
- **THEN** the dialog shows that it was withdrawn and the reason, and no answer form

#### Scenario: Earlier rounds are folded
- **WHEN** the user opens a Define gate in round 2, whose round 1 got the changes request `Split the scenario`, and unfolds the earlier rounds
- **THEN** round 1 was folded at the top and now shows its ask and `Split the scenario`

#### Scenario: Comments of an earlier round
- **WHEN** the user opens a Define gate in round 2, whose round 1 got the comment `Name the limit` on `Per-IP cap`, and unfolds the earlier rounds
- **THEN** round 1 shows `Per-IP cap` with `Name the limit`

### Requirement: Request related groups
The related panel SHALL show the groups `Spec`, `Work`, `Code`, `Review`, `Origin` and `History`, in that order, an empty one reading `None`. They SHALL list each item once, from the subject, the origin, the evidence, the briefing and a gate's findings: requirements, capabilities, scenarios and documents in `Spec`; changes, units and sessions in `Work`; pull requests in `Code`; findings in `Review`; Shapings and issues in `Origin`; cited requests and the earlier rounds in `History`.

#### Scenario: Groups of a question
- **WHEN** the user opens a question of change `per-ip-cap` that cites requirement `Per-IP cap` and issue 12
- **THEN** the panel shows the six groups in order, with `Per-IP cap` in `Spec`, `per-ip-cap` in `Work`, `#12` in `Origin`, and `None` in the others

#### Scenario: Item cited twice
- **WHEN** a requirement is cited by the evidence and by a claim
- **THEN** it is listed once

### Requirement: Main view per request kind
A request kind SHALL be able to register one main view, which the frame shows between the evidence and the briefing. The view SHALL be given the request's content, the answer draft with its comments and edits, whether the content is stale and whether an answer is being sent, and SHALL report the content version it shows with what it adds to the answer. Comments and edits MUST NOT change while an answer is being sent. The view SHALL read its content again when the version of the shown request moves, so new content waits for the reload and an answer shows what it stored. A second, different registration for a kind MUST fail. The Question SHALL need none; the Shaping review and the Define gate have theirs (see `ui-review-shaping-define`), and so has the Plan gate (see `ui-review-plan`). A kind without a registration SHALL say that its own view is not available yet and point to the evidence, and SHALL still be answerable.

#### Scenario: Kind without a view
- **WHEN** the user opens a Ship gate while no view is registered for it, chooses `Approve` and submits
- **THEN** the dialog said that its own view is not available yet, and now shows the answer `Approve`

#### Scenario: Registering a view
- **WHEN** a view is registered for `ship-gate`, and then another one for `ship-gate`
- **THEN** the first is found for `ship-gate`, and the second registration throws

#### Scenario: Shortcut in a view's editor
- **WHEN** `Approve` is chosen and `Ctrl+Enter` is pressed in a comment box of a Define gate
- **THEN** the request is not answered

#### Scenario: Locked while sending
- **WHEN** the answer of a Define gate with a comment is on its way
- **THEN** the comment can be neither edited nor removed and no comment can be added until the response arrives

### Requirement: Request dialog remote functions
The dialog SHALL use `getRequest` (`query`, the whole view), `getDiscussion` (`query`), `answerRequest` and `sendDiscussion` (each a `form` per open dialog, so a request opened twice in one stack works in both places), all with a Valibot schema, and the shell's item, draft and live functions. It MUST NOT open a live stream of its own. An unknown request SHALL give 404, a malformed query argument 400, and a malformed form field an issue.

#### Scenario: Unknown request is refused
- **WHEN** `getRequest` or `getDiscussion` is called with an id that is no request, and an answer or a message to it is sent
- **THEN** each fails with status 404

#### Scenario: Same request twice in the stack
- **WHEN** a question is opened, its change from it, and the same question again from the change's timeline, and the question on top is answered
- **THEN** the answer is recorded, and after closing the two upper dialogs the first one shows it too

### Requirement: Request dialog responses
An answer SHALL carry the new request and item and reconnect the open item streams and the waiting count in the same request. A message SHALL carry the new discussion and reconnect the open item streams.

#### Scenario: Answer updates in the same request
- **WHEN** a question is answered in its dialog
- **THEN** the response carries the answered request, and no separate `getRequest` or `getItem` request follows

### Requirement: Request dialog budget
Opening a request dialog SHALL make the same number of remote requests and of reference resolutions whatever its number of evidence references, claims, options, rounds and messages, with at most one reference batch, one forge batch and, when it shows forge items without a copy or with an old one, one refresh request per 100 items. The view of a Define gate and that of a Shaping review SHALL each read their content with one request, whatever the number of operations, changes and findings; the names a Shaping review previews are one more request, and the references inside the texts of a view add at most one reference batch and one forge batch.

#### Scenario: Small and large request
- **WHEN** a question with 1 evidence reference and no message is opened, and one with 20 references, 10 claims and 20 messages
- **THEN** both openings make the same number of remote requests and of `resolveMany` calls

#### Scenario: Small and large delta
- **WHEN** a Define gate with 1 operation is opened, and one with 30 operations over 5 capabilities
- **THEN** both openings make the same number of remote requests, one of them for the spec, but for at most one more reference batch and one more forge batch when ten of the texts of the second hold a reference

### Requirement: Define gate that cannot be approved
When the approval of a Define gate is refused with `gate-conditions-unmet`, the dialog SHALL say that the spec cannot be approved as it is and that changes can be requested, keep the input, and leave the gate open. It MUST NOT show item ids.

#### Scenario: Approval of an incomplete spec
- **WHEN** the refusal `gate-conditions-unmet` of an approval is shown
- **THEN** the message is `The spec cannot be approved as it is. Request changes to have it fixed.`

### Requirement: Plan gate that cannot be approved
When the approval of a Plan gate is refused with `gate-conditions-unmet`, the dialog SHALL say that the plan cannot be approved as it is and that changes can be requested, keep the input, and leave the gate open. When only base runs that are still going refuse it, the dialog SHALL say to wait for them instead. It MUST NOT show item ids.

#### Scenario: Approval while a run is going
- **WHEN** an approval is refused only for `base-run-pending`
- **THEN** the message is `The checks on the base are still running. Try again when they have ended.`

#### Scenario: Approval of a plan with a gap
- **WHEN** the refusal `gate-conditions-unmet` of the approval of a Plan gate is shown
- **THEN** the message is `The plan cannot be approved as it is. Request changes to have it fixed.`
