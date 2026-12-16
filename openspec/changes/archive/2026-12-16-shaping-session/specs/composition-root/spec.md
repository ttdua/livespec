## ADDED Requirements

### Requirement: Shaping sessions wiring
The composition root SHALL ensure a Shaping's session on `shaping.activated` and on `session.ended` (reason `exited` or `failed`) of a session with role `shaping` of that Shaping, and SHALL close its sessions on `shaping.approved` and `shaping.declined`. A failing handler SHALL be logged by ids and error name only; subscriptions SHALL be released on dispose.

#### Scenario: A failing handler is logged
- **WHEN** ensuring a Shaping's session throws while `shaping.activated` is handled
- **THEN** one error log holds the Shaping id and the error name, no event text, and the next event is handled

#### Scenario: Disposed container ignores Shaping events
- **WHEN** the container is disposed and `shaping.activated` is then published on its bus
- **THEN** no session is opened

#### Scenario: Activating a Shaping opens its session
- **WHEN** a test wires the container with fakes and the scripted agent session adapter, registers a pool agent and model, and opens an active Shaping
- **THEN** the session pool lists one Shaping session for it, and its first Input is the context instruction

#### Scenario: Queued Shaping gets its session on activation
- **WHEN** the Shaping limit is 1, one Shaping is active and one queued, and the active one is declined
- **THEN** the queued Shaping becomes active and the pool lists one Shaping session for it

#### Scenario: Approving or declining closes the session
- **WHEN** an active Shaping with a live Shaping session is declined, and another is approved
- **THEN** each Shaping session is `closed`

#### Scenario: A failed Shaping session is replaced
- **WHEN** the agent of an active Shaping's session exits on its own
- **THEN** the pool lists a second Shaping session for it, of generation 2

### Requirement: Shaping sessions at start
An app start step, run after the session pool's start step, SHALL ensure with a retry the session of every `active` Shaping of every project.

#### Scenario: Start opens the missing session
- **WHEN** the container is built on a data directory holding an active Shaping with no Shaping session
- **THEN** after the start steps the pool lists one Shaping session for it

#### Scenario: A restart opens no second session
- **WHEN** the container is disposed and built again on the same data directory with the same Shaping still active
- **THEN** the pool still lists one Shaping session for it

### Requirement: Shaping session request
The composition root's Shaping session source SHALL answer only for an `active` Shaping whose project can be read, with a request holding the project, the Shaping as subject, role `shaping` (read-only by its role), the project's main clone as working directory, no pack, no priority, the generation and task id `shaping:<shaping id>`.

#### Scenario: Request from an active Shaping
- **WHEN** the source is read for an active Shaping whose sources are issue #12 tagged `backend` and a message tagged `backend` and `data`
- **THEN** the request works in the project's main clone with role `shaping`, no pack, and work source tags `backend` and `data`

#### Scenario: No request for a closed Shaping
- **WHEN** the source is read for a declined Shaping
- **THEN** it answers nothing

### Requirement: Shaping session work
The request's work SHALL be of kind `shaping` with source tags the union of the tags of its sources (latest version of each) in first-seen order, left out when empty.

#### Scenario: Shaping without tags
- **WHEN** the source is read for an active Shaping whose sources carry no tags
- **THEN** the request's work is `{ kind: "shaping" }`

### Requirement: Shaping session brief
The request SHALL carry the work brief of kind `shaping` built from the Shaping's title, its sources (latest version of each) as `{ title, body }`, an issue labelled `#<number> <title>`, a message `message <id>`, a reference its ref, the body being its content or empty, and its related issues as `#<number> <title> (<state>): <reason>`.

#### Scenario: Launch decision carries the Shaping's brief
- **WHEN** an active Shaping `Rate limits` with issue #12 `Per-IP cap` carrying content "Limit requests per IP" gets its session, which then launches
- **THEN** the launch decision request carries a `shaping` work brief with title `Rate limits` and source `#12 Per-IP cap` with body "Limit requests per IP"

### Requirement: Shaping session context text
The context text SHALL be markdown holding the Shaping's title, then each source with its label, version and content cut to 8 000 characters in total, the last being `…`, then the related issues when there are any, then a line pointing to `read_forge` and `read_item`. It MUST be the same for the same Shaping.

#### Scenario: Long content is cut
- **WHEN** a source's content has 9 000 characters
- **THEN** the context holds its first 7 999 characters followed by `…`
