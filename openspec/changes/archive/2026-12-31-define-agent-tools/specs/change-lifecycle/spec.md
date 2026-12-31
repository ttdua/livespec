## ADDED Requirements

### Requirement: Change document
A change SHALL have at most one change document with the fields problem, scope, out of scope and design, a version and the time of its last write. `writeDocument(id, fields, actor)` SHALL write only the given fields, start at version 1 and raise the version by 1 with each write that changes a field, and append a `document-written` timeline row naming the written fields. A write that changes no field SHALL succeed, keep the version and append nothing. It MUST be refused with `invalid-document` when no field is given or a given one is blank, and by "Authoring a spec" otherwise, writing nothing. The document SHALL be read by change id and SHALL survive a restart and the close of its change.

#### Scenario: Written fields only
- **WHEN** `problem` is written and then `scope`
- **THEN** the document holds both at version 2, and the timeline has two `document-written` rows

#### Scenario: Same content again
- **WHEN** `problem` is written twice with the same text
- **THEN** the document is at version 1 and the timeline has one `document-written` row

#### Scenario: Blank field
- **WHEN** `scope` is written as `  `
- **THEN** the result is `invalid-document` and no document exists

### Requirement: Authoring a spec
The package SHALL own one rule for writing a change's document and spec delta: it is allowed only for a started, open change that is not paused and is in a phase of kind `specify` whose gate is not approved for the current iteration. It SHALL refuse, checked in this order, with `not-started` or `change-closed`, `change-paused`, `not-in-specify-phase` and `gate-approved`. The approval SHALL be read in the transaction of the write. The package SHALL export the check for a caller's unit of work, which reads the change only through that unit.

#### Scenario: Outside a specify phase
- **WHEN** the document of a change in `plan` is written
- **THEN** the result is `not-in-specify-phase` and nothing is stored

#### Scenario: After the approval
- **WHEN** the gate of `define` iteration 1 is approved and the document is written
- **THEN** the result is `gate-approved` and the document is unchanged

#### Scenario: Approval of an earlier iteration
- **WHEN** the gate was approved in `define` iteration 1, the change returned to `define`, and the document is written in iteration 2
- **THEN** the write succeeds

#### Scenario: Check inside a caller's unit
- **WHEN** a caller's unit checks a change that was abandoned before the unit began
- **THEN** the result is `change-closed`

### Requirement: Define gate conditions
The package SHALL decide whether the Define gate of a change can be requested. It SHALL refuse, checked in this order, with the refusals of "Authoring a spec"; `no-gate` when the phase's gate is `self`; `no-spec-delta` when the change has no spec delta; `document-incomplete` naming each of problem and scope that is not written; and `invalid-docs` with every validation issue of the docs with the change's delta applied. The last three concern the content of the gate; the package SHALL export them as a rule of their own, which holds whether the change is paused or not, so that an approval can check them again.

#### Scenario: No spec delta
- **WHEN** the conditions are checked for a change with a complete document and no spec delta
- **THEN** the refusal is `no-spec-delta`

#### Scenario: Incomplete document
- **WHEN** a change with a spec delta has a document with only `design`
- **THEN** the refusal is `document-incomplete` naming `problem` and `scope`

#### Scenario: Invalid docs
- **WHEN** the docs with the delta applied have two validation issues
- **THEN** the refusal is `invalid-docs` with both issues

#### Scenario: Content of a paused change
- **WHEN** the content conditions are checked for a paused change with a complete document and a valid delta
- **THEN** there is no refusal

#### Scenario: Gate can be requested
- **WHEN** a running change in `define` has problem, scope and a valid delta, and its gate is not approved
- **THEN** there is no refusal

### Requirement: Agent progress on a change
`recordProgress(id, { text, mark }, actor)` SHALL append a `progress` timeline row with the text, the mark (`progress`, `ready` or `blocked`) and the current phase and iteration, for a started, open change, paused or not. It MUST NOT change the change's phase, status or version. The text SHALL be stored trimmed, and a blank text MUST be refused with `invalid-change`. A change that is not started or is closed MUST be refused with `not-started` or `change-closed`.

#### Scenario: Progress is recorded
- **WHEN** progress `spec written` with mark `ready` is recorded in `define`
- **THEN** the timeline ends with a `progress` row holding that text, that mark and phase `define`, and the change is unchanged

#### Scenario: Blank progress
- **WHEN** progress `   ` is recorded
- **THEN** the result is `invalid-change` and no row is added

#### Scenario: Progress on a closed change
- **WHEN** progress is recorded on an abandoned change
- **THEN** the result is `change-closed` and no row is added

### Requirement: Phase gate read
The service SHALL return, for a started change, the gate of its current phase (`human`, `self` or `escalating`) and whether it is required on exit by "Spec phase without a spec delta" and "Gates on phase exit", without asking the phase exit checks. It SHALL return the listed row of one change, as "Change list read" defines it.

#### Scenario: Required only with a delta
- **WHEN** the gate of a change in `define` (gate `human`) is read before and after its first delta write
- **THEN** it is not required and then required

#### Scenario: Exit checks are not asked
- **WHEN** the gate of a change is read with a recording exit check bound
- **THEN** the check received no call

## MODIFIED Requirements

### Requirement: Timeline
Every command that changes a change SHALL append timeline rows in the same transaction: `created`, `context-amended`, `started`, `session-opened`, `session-replaced`, `phase-entered`, `phase-returned`, `dependency-wait`, `paused`, `resumed`, `interrupted`, `priority-changed`, `dependencies-changed`, `stuck-raised`, `document-written`, `progress`, `abandoned`, `merged`. Every transaction that appends a row SHALL publish at least one change event after commit: the row's own event, or `change.step-recorded` with the change id and the row kind for `context-amended`, `session-opened`, `dependency-wait`, `stuck-raised`, `document-written` and `progress`. A row SHALL hold a sequence number per change, its kind, the time, the actor given by the caller (`user`, `agent` or `application`), and when relevant the phase id and kind, iteration and reason. Rows MUST NOT be changed or deleted; a phase entered again SHALL be a new row: `phase-entered` for a forward move, `phase-returned` (which stands for the re-entry) for a return. Reading a timeline SHALL return the rows in sequence order.

#### Scenario: Repeated phase is a new row
- **WHEN** a change goes define → plan → build, returns to define and moves to plan
- **THEN** the timeline holds `phase-entered` rows for define 1, plan 1, build 1, a `phase-returned` row for define 2 with its reason, and a `phase-entered` row for plan 2, in that order

### Requirement: Spec phase without a spec delta
In a phase of kind `specify`, `nextPhase` SHALL read whether the change has a spec delta through the `SpecDeltas` port, in the transaction of the move, so that a delta written meanwhile is not missed. Without a delta, the phase's gate MUST NOT be required, and one call SHALL move the change to the next phase when the phase's other exit checks pass. With a delta, the gate rule of "Gates on phase exit" SHALL apply.

#### Scenario: A fix without a spec change passes define in one call
- **WHEN** a change in `define` (gate `human`) has no spec delta and no failing exit check and calls `nextPhase` once
- **THEN** it is in `plan`, and no gate approval was asked for

#### Scenario: A delta requires the Define gate
- **WHEN** the same change has a spec delta and its Define gate is not approved
- **THEN** `nextPhase` is refused with `phase-incomplete` listing the missing gate approval

#### Scenario: Delta written during the move
- **WHEN** a change in `define` has no spec delta when `nextPhase` reads its facts, and gets one before the move is stored
- **THEN** the result is `phase-incomplete` listing the missing gate approval and the change stays in `define`
