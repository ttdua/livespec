## MODIFIED Requirements

### Requirement: MCP package
The workspace SHALL contain `@livespec/mcp` at `packages/mcp`. Its root entry SHALL hold the tool registry, the session tokens, the call dispatcher, the shared read tools, the Shaping agent tools, the scout tools and their ports (`StatusReader`, `ProjectForge`, `AuditLog`, `ShapingStates`, `ShapingWrites`, `ShapingQuestions`, `ScoutSessions`, `MessageAcknowledgements`, `ScoutSurveys`). Its `./server` entry SHALL hold the audit migrations, the SQLite audit log and the MCP HTTP handler. Its `./testing` entry SHALL hold an in-memory status reader, a fake project forge, a recording audit log and in-memory fakes of the Shaping agent ports and of the scout ports.

#### Scenario: Entries resolve
- **WHEN** the root, `./server` and `./testing` entries of `@livespec/mcp` are imported
- **THEN** each import succeeds
