## Why

Every issue or PR sent to the orchestrator opens a Shaping, whatever it says. That spends a Shaping session on spam and on issues that an open Shaping or change already covers. The Shaping also starts without the issue's text, although the orchestrator read it to route it. The parts this needs are now merged: forge reads in production (#214) and source content and tags (#180). Routing by content saves those sessions, gives the Shaping agent its material at once, and shows on the forge which change handles an issue.

## What Changes

**Routing of issues and PRs**
- From: an issue or PR always goes to a Shaping.
- To: it is read and routed like any request: into the open Shaping or the change that covers it, into a new Shaping, or to a reply.
- Reason: a Shaping session is expensive and often not needed.
- Impact: non-breaking; the routing skill and the design documents change.

**Sources of a routed Shaping**
- From: one `message` source without content.
- To: the message with its text, plus one source per issue or PR chip, read from the forge by the application, with the orchestrator's tags. An issue named only for comparison becomes a reference, so approval does not comment on it.
- Reason: the Shaping session is sized and started from its sources.
- Impact: `route_message` gains optional `tags`; a failed forge read refuses the routing.

**Issues of an attached message**
- From: attaching leaves no trace on the issue or in the application.
- To: the orchestrator names the issues the request asks to handle; each is linked to the change and labelled `livespec:<change>` at once, without a comment. Routing the message elsewhere takes the link and the label back.
- Reason: the label states a fact that is already decided.
- Impact: `route_message` gains optional `issues`; the first forge write without an approval step, limited to a label the application can remove.

**Sources added to a live Shaping**
- From: stored, but the running session is not told.
- To: each reaches the session as an Input.
- Impact: replies in a Shaping's thread now reach its agent.

**Also**
- The project status lists the issue numbers of open Shapings and changes, so the orchestrator can find duplicates.
- The board shows issues linked by an attach, and updates when a message is routed.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `orchestrator`: routing tool arguments, shape sources, thread replies, named issues, issue labels, project status.
- `inputs`: routing entries hold named issues; issue links and their effects are stored with the routing.
- `shaping`: a read of the stored sources with their sequence numbers; a source that returns to an earlier version is stored again.
- `session-pool`: later sources reach the live Shaping session; the context key names the sources it covers.
- `composition-root`: wiring of added sources, the source and context texts (forge text in data blocks) and the issue label effects.
- `mcp-server`: units of a project status may carry issue numbers.
- `role-prompts`: what the routing, working and shaping skills cover.
- `ui-board`: issues of a change row and the events that update the board.

## Impact

- **Packages:** `inputs`, `orchestrator`, `shapings`, `session-pool`, `mcp` (one optional field), `prompts` (`PROMPT_SET_VERSION` 2), `contracts` and `decider` (`cutText` moves to `contracts`), `apps/web`.
- **Database:** two additive migrations, in the `inputs` and `orchestrator` modules. No existing row changes.
- **Dependencies:** none added.
- **Documents:** `20-agents.md`, `01-workflow.md` and `30-platform.md` of the workbench design.
- **Other changes:** `ship-and-merge` (#46) should read the merged issues of a change. `mcp-tools-change` (#40) ships `hand_back_message`; until then only a user redirect corrects a wrong attach.
