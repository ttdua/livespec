## Why

A started change cannot reach its Define gate: the main agent has only the four read tools, and `get_status` answers `unavailable` for a change and for a Shaping. Milestone M1 is accepted when a real agent takes an idea to an approved spec. This change (issue #454) gives the main agent the tools to write the spec and ask for its approval, under one rule: an agent can only ask, the user decides.

## What Changes

- **Main agent tools:** `write_change_document`, `edit_spec_delta`, `request_gate` (Define), `ask_question`, `reply_to_request`, `acknowledge_message`, `report_progress` and `hand_back_message`, each refused outside the states that allow it.
- **Change document:** a change stores problem, scope, out of scope and design, with a version.
- **Draft references:** the change document and the spec delta can be read and cited as references whose version rises with every edit.
- **Agent progress** appears on the change's timeline.

**What an approval covers**
- From: a delta can be written in any state of the change, also after an approval or an abandon
- To: agent writes of the document and the delta are refused, in the transaction of the write, unless the change is open and running in a `specify` phase whose gate is not approved
- Reason: an approved spec must stay the one the user saw, and a closed change must not take a lock that nothing releases
- Impact: non-breaking; no production code writes a delta today

**Second gate request**
- From: a second gate of the same origin is refused with `gate-already-open`, and nothing revises the first
- To: `request_gate` revises the open gate; after Request changes that opens its next round
- Impact: non-breaking; the requests service keeps its rule

**Replies in a discussion**
- From: only the asking session may reply, so nobody can on a Shaping review; the Input holds only the user's text
- To: the session that receives the discussion may reply, and the Input names its request
- Impact: the text of the discussion Input changes

**Tool names**
- From: a tool name is unique in the registry
- To: unique per role, so the Shaping agent and the main agent each have their own `ask_question`
- Impact: `ToolRegistry.get` takes the role

**Status**
- From: `get_status` of a change or a Shaping answers `unavailable`
- To: it answers with the state, the open requests and the tools allowed now
- Impact: the app no longer answers `unavailable` by default; a wiring can still pass a reader that does

## Capabilities

### New Capabilities
- `mcp-tools-change`: the main agent's tools up to the Define gate, their state rules, the draft references, and the status of a change and of a Shaping

### Modified Capabilities
- `mcp-server`: tool names per role; the content of the status; the entries of the package
- `mcp-tools-shaping`: adds `reply_to_request`; the allowed actions follow the refusals
- `requests`: an approval of a Define gate checks its content again; who may reply and what the discussion Input names; no second Define gate for an approved iteration; reads the state of a gate
- `change-lifecycle`: the change document, agent progress, the authoring rule, the Define gate's conditions, the gate read; new timeline rows; `nextPhase` reads the delta in its transaction
- `durable-docs`: a revision per draft delta, its read, and writes inside a caller's transaction; one more table
- `inputs`: acknowledging can be limited to messages of the user
- `orchestrator`: a hand-back can name the change it comes from
- `role-prompts`: the skills name the new tool and what to do when a named tool is not available; new prompt set version
- `composition-root`: the default status reader
- `ui-timelines`: how agent progress reads on a timeline
- `ui-request-frame`: an open gate reports edits of its drafts
- `domain-contracts`: two more steps of `change.step-recorded`

## Impact

- **Packages:** `mcp`, `changes`, `durable-docs`, `requests`, `inputs`, `orchestrator`, `prompts`, `contracts` (two step kinds in `change.step-recorded`).
- **App:** new adapters under `apps/web/src/lib/server/composition/change-agent/`; the reference search resolves drafts; timeline titles; the events a request dialog watches.
- **Database:** two additive migrations, `changes` (change document) and `docs` (delta revisions). Approved by the owner on 2026-12-30.
- **Dependencies:** no external one. `@livespec/mcp` gains the workspace dependency `@livespec/durable-docs`, for its storage-free content schemas only.
- **Not included:** phase moves and the Plan gate (#457), build tools (#458), review and ship tools (#460), the dialogs of the gate (#456).
