## MODIFIED Requirements

### Requirement: Resume after restart
When the daemon starts and its MCP origin is known, the pool SHALL resume every stored session that was `idle` or `running`: issue a new token, resume its agent session from the stored agent session id without a preamble, make it `idle`, watch it, requeue its delivered but unread Inputs, and deliver its queued Inputs with waking allowed, each Input reaching the agent once. A session whose resume fails SHALL become `failed` and keep its unread Inputs for a replacement. `pending` sessions SHALL wait for slots again, and for a `starting` session the pool SHALL first store its successor and then fail it, so a listener of its `session.ended` already finds the successor; when the successor cannot be stored, the session SHALL still be failed. Disposing the pool MUST stop agent processes without closing their sessions.

#### Scenario: Pending session keeps its pack after a restart
- **WHEN** a session opened with pack version `v1` phase `build` is still `pending` when the pool is disposed, and a new pool recovers and launches it
- **THEN** its skills are prepared with pack version `v1` and phase `build`

#### Scenario: Restart delivers unread Inputs once
- **WHEN** a session has one Input `delivered` but not read and one `queued`, the pool is disposed, and a new pool recovers on the same store with a fresh fake ACP agent
- **THEN** the fake receives `session/resume` for the stored agent session id, then both Inputs exactly once, in order; the token issued at resume resolves to the session's binding and the token of the previous run resolves to nothing

#### Scenario: Failed resume keeps Inputs
- **WHEN** the agent answers the resume with an error
- **THEN** the session is `failed`, `session.ended` with reason `failed` is published, and its unread Inputs are still unread

#### Scenario: Successor stored before the starting session fails
- **WHEN** a scout session is `starting` when the pool is disposed, and a new pool recovers on the same store with a `session.ended` listener that lists the sessions of the scout's task
- **THEN** the listener sees the failed session and a `pending` successor with the same task id

#### Scenario: Starting session fails without a successor
- **WHEN** a session is `starting` when the pool is disposed, and a new pool whose session repository refuses inserts recovers on the same store
- **THEN** the session is `failed` and `session.ended` with reason `failed` is published
