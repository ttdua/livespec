## MODIFIED Requirements

### Requirement: Registration checks
The registry MUST refuse, by throwing an error that names the tool and the reason, a tool whose name does not match `^[a-z][a-z0-9_]{0,63}$`, whose name is already registered, whose role list is empty or names an unknown role, whose argument schema is not an object schema, or whose argument schema allows unknown keys: the top-level schema and every object schema nested in it (object properties, array items and union members) MUST refuse unknown keys, that is generate `additionalProperties: false`. A refused tool MUST NOT change the registry. A call with an argument key the schema does not name SHALL therefore answer `invalid`.

#### Scenario: Duplicate name is refused
- **WHEN** a second tool named `report_progress` is registered
- **THEN** registration throws an error naming `report_progress`, and the first tool is unchanged

#### Scenario: Invalid name or roles are refused
- **WHEN** tools named `Report-Progress`, `x` with an empty role list, and `y` with role `admin` are registered
- **THEN** each registration throws an error naming the tool and the reason

#### Scenario: Loose argument schemas are refused
- **WHEN** tools whose arguments are `v.looseObject({ text })`, `v.object({ text })`, and `v.strictObject({ items: v.array(v.object({ text })) })` are registered
- **THEN** each registration throws a `ToolRegistrationError` naming the tool, and none is listed

#### Scenario: Unknown key is invalid
- **WHEN** a tool registered with `v.strictObject({ text: v.string() })` is called with `{ text: "a", projectId: "p2" }`
- **THEN** the result is `invalid` with an issue naming `projectId`, and neither the state check nor the handler runs

### Requirement: Tool registration
A module SHALL register a tool with a name, a description, the session roles allowed to call it, a Valibot strict object schema for its arguments, an optional state check and a handler. The registry SHALL keep, for each tool, the JSON Schema generated from its argument schema.

#### Scenario: Valid tool is registered
- **WHEN** a tool `report_progress` for roles `shaping` and `main` with the schema `v.strictObject({ text: v.string() })` is registered
- **THEN** the registry lists it for the roles `shaping` and `main` with a JSON Schema of type `object` holding property `text` and `additionalProperties: false`

### Requirement: MCP package
The workspace SHALL contain `@livespec/mcp` at `packages/mcp`. Its root entry SHALL hold the tool registry, the session tokens, the call dispatcher, the shared read tools, the Shaping agent tools and their ports (`StatusReader`, `ProjectForge`, `AuditLog`, `ShapingStates`, `ShapingWrites`, `ShapingQuestions`, `ScoutSessions`, `MessageAcknowledgements`). Its `./server` entry SHALL hold the audit migrations, the SQLite audit log and the MCP HTTP handler. Its `./testing` entry SHALL hold an in-memory status reader, a fake project forge, a recording audit log and in-memory fakes of the Shaping agent ports.

#### Scenario: Entries resolve
- **WHEN** the root, `./server` and `./testing` entries of `@livespec/mcp` are imported
- **THEN** each import succeeds
