## ADDED Requirements

### Requirement: Gate decision milestone
The domain SHALL plan the `answer` Input of an answer or a Request changes on a gate request (`define-gate`, `plan-gate`, `ship-gate`, `shaping-review`) with the effort trigger `gate` and id `request:<request id>:round:<round>`, the round being the one answered or closed. The trigger MUST NOT change the Input's class, key or text.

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
- **WHEN** the user approves a Shaping review asked by Shaping session `sh-1`
- **THEN** `sh-1` received one `answer` Input with trigger `gate`

### Requirement: Stuck and scope answer milestone
The domain SHALL plan the `answer` Input of an answer to a `stuck` or `scope-decision` request with the effort trigger `answer` and id `request:<request id>:answer`. The answer of a `question`, `amendment` or `new-dependency` request and every discussion message MUST carry no trigger.

#### Scenario: Stuck and scope answers carry answer
- **WHEN** the user answers Stuck request `r-3` and scope-decision request `r-4`
- **THEN** their `answer` Inputs carry trigger `answer` with ids `request:r-3:answer` and `request:r-4:answer`

#### Scenario: Questions and discussion carry no trigger
- **WHEN** the user answers a question and sends a discussion message on an amendment
- **THEN** neither Input carries a trigger

## MODIFIED Requirements

### Requirement: Inputs reach the asker
Inputs created by a request SHALL be enqueued for its asking session with an idempotency key per request and round or message, and with their effort trigger when they have one, through the `RequestInputs` port. A request without an asking session SHALL send them to the main session of its change through the `MainSessionOf` port; when there is none, the Input SHALL be skipped and a warning logged with ids only, and the command SHALL still succeed. A failed enqueue SHALL be logged with ids and the code only and MUST NOT change the command result.

#### Scenario: Application-raised request reaches the main session
- **WHEN** a Stuck request raised by the application is answered and the change's main session is `s-9`
- **THEN** one `answer` Input with trigger `answer` is enqueued for `s-9`

#### Scenario: Failed enqueue keeps the answer
- **WHEN** the request inputs fake rejects the next enqueue and the user answers a Ship gate
- **THEN** the request is answered, and one warning names the request id and the code
