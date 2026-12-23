## MODIFIED Requirements

### Requirement: Crash recovery
When the pi process of a session exits unexpectedly, the session SHALL survive. A turn in flight MUST end with `stopReason: end_turn` after an `agent_message_chunk` explaining the crash, marked with `_meta.piAcp.warning: "runtime_exited"`. The next `session/prompt` MUST respawn pi with the same session id, the same spawn flags and the same MCP servers, so that the conversation continues. When the respawned pi has lost the earlier context, the `agent_message_chunk` that says so MUST be marked with `_meta.piAcp.warning: "context_lost"`.

#### Scenario: Crash mid-turn then continue
- **WHEN** pi exits while a turn is streaming and the client then sends another `session/prompt`
- **THEN** the first turn ends with `end_turn` after a crash notice, and the second prompt runs on a new pi process spawned with the same `--session-id` and the same tool, skill and extension flags

#### Scenario: Context could not be restored
- **WHEN** the respawned pi reports an empty conversation for a session that had messages
- **THEN** the turn proceeds, and an `agent_message_chunk` first states that earlier context was lost

#### Scenario: Notices of the adapter are marked
- **WHEN** pi exits while a turn is streaming, and the respawned pi reports an empty conversation at the next prompt
- **THEN** the crash notice has `_meta.piAcp.warning: "runtime_exited"`, the context notice has `_meta.piAcp.warning: "context_lost"`, and no chunk of the agent's own text has that field
