## Why

The Shaping agent can only read today: the MCP server lists the shared read tools and nothing else for the role `shaping`, so a Shaping session cannot record what it checked, ask the user, propose the outcome, start a scout, acknowledge a message or report progress. Issue #39 adds these tools on top of the merged `mcp-server`, `shaping` and `references-search` changes, and lands the strict-argument fix carried over from the `mcp-server` verify before the first write tool.

## What Changes

- New Shaping agent tools, registered for the role `shaping` only and acting on the Shaping of the session's binding: `record_findings`, `ask_question`, `submit_shaping_brief`, `dispatch_subagent` (scouts only), `acknowledge_message`, `report_progress`. Each refuses calls the Shaping's state does not allow; a brief missing required fields is refused.
- The composition root registers the tools against the Shapings service, the Requests service, the session pool and the Input queue, and wires the Shaping signals to open requests so a pending question shows the Shaping `waiting-for-you`.

**Tool arguments**
- From: a tool may register a non-strict object schema, so unknown keys reach the handler.
- To: registration refuses any argument schema with an object that allows unknown keys, at any depth; a call with an unknown key answers `invalid`.
- Reason: carried over from the `mcp-server` verify (warning 2); write tools must not receive keys the registry never checked.
- Impact: non-breaking; every registered tool is already strict.

**Shaping progress**
- From: the Shaping timeline has nine fixed step kinds and no agent progress.
- To: a `recordProgress` command appends a `progress` row with the agent's one-line text on an active Shaping, also while its brief is in review.
- Reason: `report_progress` needs a home on the Shaping timeline.
- Impact: non-breaking; new command and row kind.

**Questions about a Shaping**
- From: only a Shaping review may have a Shaping subject; a question about a Shaping is refused with `invalid-subject`.
- To: a `question` may also have a Shaping subject, without an origin phase.
- Reason: `ask_question` asks the user from a Shaping session.
- Impact: non-breaking; other kinds keep their subject rules.

**Acknowledgement line**
- From: acknowledging an instruction Input only changes its state.
- To: a session acknowledges its oldest unacknowledged delivered instruction with a one-line text that is stored with the Input and returned by its reads.
- Reason: the chat shows the acknowledgement line under the user's message; the main agent (`mcp-tools-change`) reuses it.
- Impact: non-breaking; one more stored field, one more command, one additive migration.

## Capabilities

### New Capabilities
- `mcp-tools-shaping`: the six Shaping agent tools, their state checks, argument shapes and results, and their composition wiring.

### Modified Capabilities
- `mcp-server`: "Registration checks" also refuses non-strict argument schemas.
- `shaping`: "Shapings service surface" gains `recordProgress`; "Shaping timeline" gains the `progress` row kind.
- `requests`: "Request kinds and subjects" allows a question about a Shaping.
- `inputs`: "Acknowledge an instruction" stores an acknowledgement line and adds acknowledging a session's next instruction.

## Impact

- `packages/mcp`: strict `ToolArgs` and registration check; new `src/tools/shaping-agent.ts` with its ports and `testing` fakes.
- `packages/shapings`: `recordProgress` command, `progress` step kind (stored in the existing `detail` column; no migration).
- `packages/requests`: `subjectProblem` in `src/domain/validate-request.ts` accepts a question with a Shaping subject.
- `packages/inputs`: acknowledgement line column (additive migration), `acknowledgeNext(sessionId, line)`.
- `apps/web/src/lib/server/composition`: tool registration in `wire-mcp.ts`, adapters over Shapings, Requests, the session pool and the Input queue; Shaping signals from open requests.
- No new third-party dependency.
