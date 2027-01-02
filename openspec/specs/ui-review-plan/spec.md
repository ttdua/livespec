# ui-review-plan Specification

## Purpose

The main view of the Plan gate in the request dialog. It shows the user the units of a plan, their order, the coverage of the spec delta and the base run of each `Verify`, lets the user edit the classification of a unit, and says what keeps the plan from being approved or has changed since the question.

## Requirements

### Requirement: Plan gate view
The main view of a Plan gate SHALL show the units not dropped in plan order. Each SHALL show its name, how many scenarios it covers, the units it depends on, the outcome of its `Verify` on the base in words, its difficulty, its tags and its build mode with who proposed it (the agent, the decider, the rules or the user). Its details SHALL open in place and show its files, its `Verify` command, the requirements and scenarios it covers by name, and the output of the base run. Internal ids MUST NOT be shown.

#### Scenario: Plan is read in the gate
- **WHEN** the user opens a Plan gate with the units `api` and `form` and opens the details of `form`
- **THEN** both units are shown with difficulty and build mode, and `form` shows its files, its `Verify`, the scenario it covers and the output of its run

#### Scenario: Run that did not end red
- **WHEN** a Plan gate is shown whose units' runs are red, green, could not run because of a timeout, are running and are missing
- **THEN** each is named in words, and the last four are marked as problems

### Requirement: Order of the units
When a unit depends on another, the view SHALL show the units in the order of their dependencies, each naming those it comes after in text.

#### Scenario: Order follows the dependencies
- **WHEN** the user opens a Plan gate whose unit `form` depends on `api`
- **THEN** `api` comes before `form`, which says `after api`

#### Scenario: Independent units
- **WHEN** no unit depends on another
- **THEN** no order is shown

### Requirement: Coverage of the plan
The view SHALL list every scenario of every requirement the spec delta adds or changes, grouped by requirement, with the names of the units that cover it. A scenario no unit covers SHALL be marked with the words `Not covered` and not by colour alone, and the number of gaps SHALL be shown before the list. A change without a spec delta SHALL say that there is nothing to cover.

#### Scenario: Coverage gap is marked
- **WHEN** the user opens a Plan gate whose plan leaves the scenario `Header missing` uncovered
- **THEN** `Header missing` says `Not covered` and the coverage names one gap

#### Scenario: Change without a delta
- **WHEN** the change of a Plan gate has no spec delta
- **THEN** the coverage says that the change has no spec change to cover

### Requirement: What needs attention on a plan
Before the units the view SHALL list every issue of the plan's named checks and every reason to ask for the gate, in plain words with the names of the units. An issue that cannot be waived SHALL block the approval with a text that says so, while Request changes stays possible. An exceeded size limit SHALL say that approving accepts it.

#### Scenario: Size limit can be accepted
- **WHEN** a Plan gate shows nine units with a limit of eight
- **THEN** the view says that nine units exceed the limit of eight and that approving accepts it, and the approval is possible

#### Scenario: Plan changed for the worse
- **WHEN** the plan of an open Plan gate is written again with a coverage gap and the dialog is reloaded
- **THEN** the gap is listed, the submit of `Approve` is disabled with the reason, and that of Request changes is enabled

#### Scenario: Reasons of an escalation
- **WHEN** a plan holds a unit tagged `data`
- **THEN** the view says that `store` changes data and that this is why the plan is shown

### Requirement: Editing the classification
While a Plan gate can be answered, the user SHALL be able to edit the difficulty, the tags and the build mode of each unit. A tag that follows from the unit's files MUST NOT be removable and SHALL say so. An edited build mode SHALL be shown as proposed by the user. The edits SHALL be kept in the draft, MUST NOT change while an answer is being sent, SHALL be part of the approval, and SHALL be sent as comments on their units with Request changes. An edit of a unit that is no longer in the plan SHALL be dropped.

#### Scenario: Edit and approve
- **WHEN** the user sets `form` to difficulty High and build mode Inline and approves
- **THEN** the gate shows the approval, and `form` with High and Inline by you

#### Scenario: Edits survive closing
- **WHEN** the user edits the difficulty of `form`, closes the dialog and opens the gate again
- **THEN** `form` has the edited difficulty

#### Scenario: Edits with Request changes
- **WHEN** the user sets `form` to High and requests changes with `Split the form`
- **THEN** the gate waits for a revision and shows `Split the form` and, for `form`, that `Difficulty: high` was wanted

#### Scenario: Inferred tag stays
- **WHEN** a unit with the file `web/Form.svelte` is shown
- **THEN** its tag `frontend` is checked, cannot be changed and says that it follows from the files

#### Scenario: Edited unit is gone
- **WHEN** the draft holds an edit of `form` and the plan is written without it
- **THEN** after the reload the other edits are kept and the approval is accepted

### Requirement: Plan gate that moved on
The view SHALL say that the plan changed after the gate was requested, or after it was answered, and that the newest plan is shown. An edit stored with the approval MUST NOT count as such a change. A closed gate MUST NOT offer edits.

#### Scenario: Plan written after the question
- **WHEN** the plan is written after the gate was requested and the gate is opened
- **THEN** the view says that the plan changed after the question and shows the new plan, also when the gate was withdrawn meanwhile

#### Scenario: Approved with edits
- **WHEN** a gate was approved with edits and is opened again
- **THEN** the view shows the edited values without saying that the plan changed

#### Scenario: Amended after the approval
- **WHEN** a unit of an approved plan is amended and the gate is opened
- **THEN** the view says that the plan changed after the answer

### Requirement: Plan gate remote function
The view SHALL read its content with `getPlanGate`, one `query` by request id with a Valibot schema, which carries the content version that belongs to the content and reads again when that version moved meanwhile. While the gate can be answered, a base run that ends SHALL change the live version of the dialog, so that `Content changed` is offered and the Reload shows the new outcome; it MUST NOT change the content version an answer is checked against. An unknown request and one of another kind SHALL give 404, and a malformed id 400. Opening a Plan gate SHALL make the same number of remote requests whatever the number of units, scenarios and runs.

#### Scenario: Plan written during the read
- **WHEN** the plan is written between the reads of a Plan gate's content
- **THEN** the answer holds the new plan with the new content version

#### Scenario: Request of another kind
- **WHEN** `getPlanGate` is called with the id of a question and with an unknown id
- **THEN** each fails with status 404

#### Scenario: Base run ends while the gate is open
- **WHEN** the dialog of a Plan gate shows a running base run that blocks the approval, and the run ends red
- **THEN** `Content changed` is shown, and after Reload the approval is possible

#### Scenario: Small and large plan
- **WHEN** a Plan gate with 1 unit is opened, and one with 20 units and 60 scenarios
- **THEN** both openings make the same number of remote requests, one of them for the plan
