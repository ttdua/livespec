# ui-review-shaping-define Specification

## Purpose

The main views of the Shaping review and the Define gate in the request dialog. They show the user the whole brief or spec an approval covers, let the user edit a proposed change and comment on single items, and make sure that an answer is given on the content shown.

## Requirements

### Requirement: Shaping review view
The dialog of a Shaping review SHALL show the brief as its main view: the user's decisions, each proposed change, each amendment with the change's name, its note and the issues it covers, or the reason for no change, and the findings with their status and evidence. A proposed change SHALL show its final name, priority, intent, scope, out of scope and, when present, constraints, open questions, affected items, covered issues and dependencies by name. Ids MUST NOT be shown.

#### Scenario: Brief is shown in full
- **WHEN** the user opens the review of a brief with the decision `keep the default at 100`, the change `rate-limit` with a constraint and an open question, the change `per-ip-cap` depending on it, an amendment of `add-login` and a confirmed finding
- **THEN** the dialog shows the decision, both changes with intent, scope and out of scope, the constraint, the open question, `add-login` with its note, and the finding as confirmed with its evidence

#### Scenario: Brief without a change
- **WHEN** the user opens the review of a brief that proposes no change because `already fixed by add-login`
- **THEN** the dialog shows that reason and that notes given with an approval stay on this review, because no change receives them

### Requirement: Review of a replaced brief
A closed review whose brief was replaced by a later one SHALL show the text stored with the review and MUST NOT show the later brief.

#### Scenario: Review of round 1 after round 2
- **WHEN** changes were requested on a brief proposing `rate-limit`, a second brief proposing `burst-cap` was submitted, and the first review is shown
- **THEN** it shows `rate-limit` and not `burst-cap`

### Requirement: Dependency graph of a brief
When a proposed change has a dependency, the review SHALL show the changes as a graph in which each one comes after those it depends on, following the edits of the user. The same relations SHALL be readable as text.

#### Scenario: Graph follows the edits
- **WHEN** the user removes the dependency of `per-ip-cap` on `rate-limit` in the review
- **THEN** the graph, which showed `rate-limit` before `per-ip-cap`, is gone

### Requirement: Editing proposed changes
While a Shaping review can be answered, the user SHALL be able to edit the name, priority and dependencies of each proposed change; the dependencies offered SHALL be the other proposed changes and the existing changes the brief names. The edits SHALL be kept in the draft, be part of the approval, and be sent to the Shaping agent as comments with Request changes.

#### Scenario: Rename and approve
- **WHEN** the user renames `rate-limit` to `request-limit`, sets its priority to High and approves
- **THEN** the review shows the approval and the change as `request-limit` with priority high, and the project's board lists the change `request-limit`

#### Scenario: Edits survive closing
- **WHEN** the user renames a change, closes the dialog and opens the review again
- **THEN** the change has the new name

#### Scenario: Edits with Request changes
- **WHEN** the user renames `rate-limit` to `request-limit` and requests changes with `Split the cap`
- **THEN** the closed review shows `Split the cap` and, for `rate-limit`, that the name `request-limit` was wanted

### Requirement: Proposed changes of a closed review
A closed review SHALL show the proposed changes without fields: an approved one the values that were approved and the names of the created changes, any other no final name.

#### Scenario: Approved review shows what was created
- **WHEN** the view of a review is built that was approved with `rate-limit` renamed to `request-limit`
- **THEN** it shows the change as `request-limit`, not `request-limit-2`, with the approved priority and dependencies

### Requirement: Invalid edits stop the approval
An invalid name, a repeated name or a dependency cycle MUST be shown at the change and MUST stop the submit of an approval, keeping the input.

#### Scenario: Invalid name
- **WHEN** the user renames `rate-limit` to `Rate Limit` and submits an approval
- **THEN** the change says that a name has lower-case letters, digits and single hyphens, and the review stays open with the input

#### Scenario: Dependency cycle
- **WHEN** the user makes `rate-limit` depend on `per-ip-cap`, which depends on it, and submits an approval
- **THEN** both changes say that they depend on each other, and the review stays open

### Requirement: Final names
Each proposed change SHALL show the name it will get, following the edits, and SHALL say so when it differs from the name entered because that one is taken. The approval SHALL carry the names shown. When a name was taken meanwhile, the approval SHALL be refused, saying so, and the new names SHALL be shown. While the names of the current edits are not known, the approval MUST NOT be submitted, and a failed read SHALL be shown with a way to try again.

#### Scenario: Taken name shows its suffix
- **WHEN** the user opens a review proposing `rate-limit` in a project that has a change of that name
- **THEN** the change shows that it will be named `rate-limit-2`

#### Scenario: Name taken before the approval
- **WHEN** a review shows the final name `rate-limit`, a change `rate-limit` is created, and the approval is submitted
- **THEN** the dialog says that a name was taken in the meantime, shows `rate-limit-2`, keeps the notes, and a second submit succeeds

### Requirement: Define gate view
The dialog of a Define gate SHALL show, as its main view, the change document (problem, scope, out of scope and design, a field that is not written left out) and then the spec delta: one entry for every operation, requirements grouped under their capability, then glossary terms, decisions, product and constraints. Ids MUST NOT be shown.

#### Scenario: Whole spec is read in the gate
- **WHEN** the user opens the Define gate of a change whose document has a problem, a scope and a design, and whose delta adds a requirement with a scenario, changes another, removes a third and adds a glossary term
- **THEN** the dialog shows the three texts, the requirements under their capability marked `New`, `Changed` and `Removed`, the scenario with its `WHEN` and `THEN`, and the term marked `New`

### Requirement: Entries of the spec delta
Each entry SHALL be marked `New`, `Changed` or `Removed`. An operation on a capability SHALL be an entry with its name, purpose and owned paths. A removed entry SHALL show its living content, and the requirements removed with their capability SHALL be listed as removed. A requirement SHALL show its text and its scenarios as cards with `WHEN` and `THEN` lines.

#### Scenario: Removed capability lists its requirements
- **WHEN** the view of a delta that removes a capability with two requirements is built
- **THEN** the capability and both requirements are marked `Removed` and show their living text

#### Scenario: Every kind of item has an entry
- **WHEN** the view of a delta that changes a capability's purpose, a decision, the product text and the constraints is built
- **THEN** each has one entry marked `Changed` with its difference

### Requirement: Gate whose drafts moved on
A gate whose spec delta holds no operation SHALL say what became of it instead of showing an empty spec: that it is part of the specs now for a merged change, otherwise that it holds no change. A closed gate whose drafts were edited after it closed SHALL say that the shown text is newer than the answer.

#### Scenario: Drafts gone after the merge
- **WHEN** the approved Define gate of a merged change is shown
- **THEN** the dialog shows the change document and that the spec changes are now part of the specs

#### Scenario: Delta emptied while the gate waits
- **WHEN** every operation of the delta of an open Define gate is removed and the gate is shown
- **THEN** it says that the spec delta holds no change

#### Scenario: Drafts edited after the answer
- **WHEN** the view of an approved gate is built whose spec delta was edited after the approval
- **THEN** it says that the shown text is newer than the answer

### Requirement: Differences of changed items
A changed entry SHALL show every text field that differs, its name included, with the removed and added words marked, not by colour alone, and its scenarios each as unchanged, new, changed or removed, matched by name; a changed scenario marks the words of its lines. A toggle SHALL show the raw spec text of every touched file as a line diff instead, and back; a line whose reference changed while its text reads the same SHALL say so, also when it moved within the shown files.

#### Scenario: Changed words are marked
- **WHEN** a requirement's text changes from `Requests SHALL be capped.` to `Requests per IP SHALL be capped.`
- **THEN** `per IP` is marked as added, nothing is marked as removed, and the marks are exposed to assistive technology as an insertion

#### Scenario: Scenarios of a changed requirement
- **WHEN** a requirement is renamed and has one scenario kept, one with a different `THEN` line, one added and one dropped
- **THEN** its name shows both names marked, and the four scenarios are unchanged, changed with the words of that line marked, new and removed

#### Scenario: Raw text
- **WHEN** the user switches the spec changes of a Define gate to the raw text
- **THEN** the dialog shows the path of the spec file with the added and removed lines, and switching back shows the entries again

#### Scenario: Only a reference changes
- **WHEN** the agent changes a requirement only in which item a reference in its text points to, its label staying the same, and the gate is shown as raw text
- **THEN** the spec file is listed with that line removed and added, the added line says that its reference changed, and no id is shown

#### Scenario: Moved line with another reference
- **WHEN** the raw text of a delta is built in which one line moved past an unchanged one and now points to another item, a second line only moved, and a capability was renamed while a reference in its text changed
- **THEN** the added line of the first and of the third says that its reference changed, and the second does not

#### Scenario: Very long text
- **WHEN** the difference of two texts of 20000 words without a common word is built
- **THEN** it is one removed and one added block

### Requirement: Drafts newer than the question
When the change document or the spec delta changed after the gate was asked, the view SHALL say that the agent edited the spec after it asked and that the newest version is shown. The answer covers the version shown.

#### Scenario: Edited after the question
- **WHEN** a Define gate is asked, the agent changes a requirement, and the gate is opened
- **THEN** the dialog says that the spec was edited after the question and shows the new text, and an approval is accepted

#### Scenario: Edited while open
- **WHEN** a Define gate is open and the agent edits its spec delta
- **THEN** `Content changed` is shown, the shown spec stays, and after Reload the new text is shown

### Requirement: Inline comments on reviewed items
While a review can be answered, the user SHALL be able to add, edit and remove one comment on each requirement and each scenario of a Define gate and on each proposed change of a Shaping review. Comments SHALL be kept in the draft and sent with an approval and with Request changes. A blank comment SHALL be removed. Sending an answer locks them (see `ui-request-frame`).

#### Scenario: Comment on a scenario
- **WHEN** the user comments `Name the limit` on the scenario `Burst` of a Define gate and requests changes with `Be precise`
- **THEN** the dialog waits for a revision and shows `Be precise` and the comment `Name the limit` with `Burst`

#### Scenario: Comment on a proposed change
- **WHEN** the user comments `Per route, please` on `rate-limit` and approves the Shaping review
- **THEN** the review shows the approval with the comment `Per route, please` with `rate-limit`

### Requirement: Comments belong to their item
A comment SHALL stay on its item when the item is revised. When the item is gone, the comment SHALL be listed with its label as about something that is no longer there, and can still be edited, removed and sent. The comments the user gave on an item in an earlier round of a gate SHALL be shown at that item. Scenarios of one requirement with the same name share one comment, shown at the first.

#### Scenario: Comment survives a revision
- **WHEN** a comment was written on a requirement of an open Define gate, the agent changes that requirement's text and name, and the dialog is reloaded
- **THEN** the comment is on that requirement

#### Scenario: Commented item is gone
- **WHEN** a comment was written on a scenario, the agent removes that scenario, and the dialog is reloaded
- **THEN** the comment is listed with the scenario's name as about something that is no longer there, and it is sent with the answer

#### Scenario: Earlier comment at its item
- **WHEN** the user opens a Define gate in round 2 whose round 1 got the comment `Name the limit` on a requirement
- **THEN** that requirement shows `Name the limit` as a comment of round 1

### Requirement: Review view remote functions
The views SHALL use `getDefineGate` and `getShapingReview` (each one `query` by request id) and `previewNames` (`query`), all with a Valibot schema. A content read SHALL carry the content version of the request that belongs to it: when the version moved while the content was read, the content MUST be read again. An unknown request and one of another kind SHALL give 404, and a malformed argument 400. The answer SHALL go through the form of the request frame.

#### Scenario: Edit during the read
- **WHEN** the spec delta is edited between the reads of a Define gate's content
- **THEN** the answer holds the new spec with the new content version

#### Scenario: Request of another kind
- **WHEN** `getDefineGate` is called with the id of a question and with an unknown id
- **THEN** each fails with status 404
