## MODIFIED Requirements

### Requirement: Shaping sessions wiring
The composition root SHALL ensure a Shaping's session on `shaping.activated`, on `shaping.step-recorded` with step `sources-added`, and on `session.ended` (reason `exited` or `failed`) of a session with role `shaping` of that Shaping, and SHALL close its sessions on `shaping.approved` and `shaping.declined`. A failing handler SHALL be logged by ids and error name only; on dispose, subscriptions SHALL be released and waiting replacements cancelled.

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
- **WHEN** the agent of an active Shaping's session exits on its own, and 10 seconds pass
- **THEN** the pool lists only the failed session for it before the 10 seconds have passed, and a second one, of generation 2, after them

#### Scenario: Added source reaches the running session
- **WHEN** a source is added to an active Shaping with a live session
- **THEN** the session gets one Input with that source's text

#### Scenario: Source added to a queued Shaping waits
- **WHEN** a source is added to a queued Shaping
- **THEN** no session is opened, and after its activation the context holds that source

#### Scenario: Declining cancels a waiting replacement
- **WHEN** the agent of an active Shaping's session exits on its own, the Shaping is declined within 10 seconds, and 10 seconds pass
- **THEN** the pool lists one Shaping session for it

#### Scenario: Disposed container opens no waiting replacement
- **WHEN** the agent of an active Shaping's session exits on its own, the container is disposed within 10 seconds, and 10 seconds pass
- **THEN** no replacement is waiting and no session is opened
