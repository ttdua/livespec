## MODIFIED Requirements

### Requirement: Agent briefing
The briefing SHALL be shown after the evidence in an area labelled as the agent's advice, one entry per claim with its references as chips. A claim whose support is `unsupported` SHALL be marked `unsupported`. A request without a briefing, and a kind whose own view says that it shows the briefing itself, MUST NOT show the area.

#### Scenario: Unsupported claim is marked
- **WHEN** the user opens a question whose briefing has a claim citing `Per-IP cap` and the claim `X-Forwarded-For can be spoofed` citing nothing
- **THEN** both claims are in the area labelled as advice, and only the second is marked `unsupported`

#### Scenario: View that shows the briefing itself
- **WHEN** a Shaping review with a briefing is shown
- **THEN** the area labelled as advice is not shown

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

### Requirement: Main view per request kind
A request kind SHALL be able to register one main view, which the frame shows between the evidence and the briefing. The view SHALL be given the request's content, the answer draft with its comments and edits, whether the content is stale and whether an answer is being sent, and SHALL report the content version it shows with what it adds to the answer. Comments and edits MUST NOT change while an answer is being sent. The view SHALL read its content again when the version of the shown request moves, so new content waits for the reload and an answer shows what it stored. A second, different registration for a kind MUST fail. The Question SHALL need none; the Shaping review and the Define gate have theirs (see `ui-review-shaping-define`). A kind without a registration SHALL say that its own view is not available yet and point to the evidence, and SHALL still be answerable.

#### Scenario: Kind without a view
- **WHEN** the user opens a Plan gate while no view is registered for it, chooses `Approve` and submits
- **THEN** the dialog said that its own view is not available yet, and now shows the answer `Approve`

#### Scenario: Registering a view
- **WHEN** a view is registered for `plan-gate`, and then another one for `plan-gate`
- **THEN** the first is found for `plan-gate`, and the second registration throws

#### Scenario: Shortcut in a view's editor
- **WHEN** `Approve` is chosen and `Ctrl+Enter` is pressed in a comment box of a Define gate
- **THEN** the request is not answered

#### Scenario: Locked while sending
- **WHEN** the answer of a Define gate with a comment is on its way
- **THEN** the comment can be neither edited nor removed and no comment can be added until the response arrives

### Requirement: Request dialog budget
Opening a request dialog SHALL make the same number of remote requests and of reference resolutions whatever its number of evidence references, claims, options, rounds and messages, with at most one reference batch, one forge batch and, when it shows forge items without a copy or with an old one, one refresh request per 100 items. The view of a Define gate and that of a Shaping review SHALL each read their content with one request, whatever the number of operations, changes and findings; the names a Shaping review previews are one more request, and the references inside the texts of a view add at most one reference batch and one forge batch.

#### Scenario: Small and large request
- **WHEN** a question with 1 evidence reference and no message is opened, and one with 20 references, 10 claims and 20 messages
- **THEN** both openings make the same number of remote requests and of `resolveMany` calls

#### Scenario: Small and large delta
- **WHEN** a Define gate with 1 operation is opened, and one with 30 operations over 5 capabilities
- **THEN** both openings make the same number of remote requests, one of them for the spec, but for at most one more reference batch and one more forge batch when ten of the texts of the second hold a reference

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
