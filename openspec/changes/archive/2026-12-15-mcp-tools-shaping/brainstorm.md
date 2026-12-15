## Design Summary

The Shaping agent gets its six livespec tools over the MCP server: `record_findings`, `ask_question`, `submit_shaping_brief`, `dispatch_subagent` (scouts only), `acknowledge_message` and `report_progress`. They are registered for the role `shaping` only and act on the Shaping the session token is bound to (30-platform.md › Shaping agent). Scope, out of scope and acceptance criteria are settled by issue #39; this brainstorm only confirms the design and settles where two tools store their writes.

What each tool does, built on the merged changes:

- `record_findings`: 1 to N checked claims with status and evidence. Each call goes to the Shapings service's findings command (`shaping` spec, Requirement: Findings), which validates the batch and refuses it in the states it already names (`shaping-queued`, `brief-in-review`, `shaping-closed`).
- `submit_shaping_brief`: writes the brief and requests the Shaping review (`shaping` spec, Requirements: Shaping brief, Shaping review request). A brief missing required fields is refused with `invalid-brief`, listing every issue.
- `ask_question`: opens a non-blocking `question` request about the bound Shaping with 2 to 4 candidate answers and their consequences, asked by the calling session (`requests` spec, Requirements: Request kinds and subjects, Required context). The agent never answers it; the answer comes back to the session as an Input.
- `dispatch_subagent`: starts a scout session for the same Shaping with a task, through the session pool (`session-pool` spec, Requirement: Opening a session). Other roles are refused.
- `acknowledge_message`: writes the one-line acknowledgement under the user's message that reached the session, once per message.
- `report_progress`: adds a progress entry to the Shaping's timeline; it is not shown in the chat.

Each tool refuses calls the Shaping's state does not allow before it writes anything: recording findings, asking, dispatching and submitting a brief need an active Shaping that is not in review; acknowledging and reporting progress stay allowed while the brief waits for the user, but not on a queued or closed Shaping.

The carried-over item from `mcp-server` verify (warning 2) lands with these first write tools: tool arguments become strict, so a call with an unknown key answers `invalid` and a tool with a loose argument schema cannot be registered. This alters the `mcp-server` requirement "Registration checks" (one more refusal reason).

Two writes have no home today, so this change extends two merged capabilities (agreed with the user):

- **Progress** becomes a new Shaping timeline row `progress` with the agent's text. This alters the `shaping` requirements "Shapings service surface" (one more command) and "Shaping timeline" (one more row kind). The row bumps the Shapings version like every row, so open screens follow it.
- **Acknowledgement** becomes a text stored with the acknowledged instruction Input in `inputs`, given by the session the Input was delivered to; an Input of another session is refused. This alters the `inputs` requirement "Acknowledge an instruction". `mcp-tools-change` reuses it for the main agent.

A question about a Shaping is refused today: the requests rules allow a Shaping subject only for the Shaping review (`requests` spec, Requirement: Request kinds and subjects). This change alters that requirement so a `question` may also be about a Shaping (found by the plan review after the brainstorm gate).

So that an unanswered question shows the Shaping as `waiting-for-you` (`shaping` spec, Requirement: Shaping derived status), the composition wires the Shapings signals to the open requests of each Shaping instead of the current "none" adapter.

## Alternatives Considered

### Alternative A: Both writes as Shaping timeline rows
- **Approach**: add `progress` and `message-acknowledged` rows to the Shaping timeline; touch only the `shaping` spec.
- **Pros**: one capability changed; all Shaping history in one place.
- **Cons**: the acknowledgement lives apart from the Input it acknowledges, so the chat must join two stores; `mcp-tools-change` needs its own copy for changes.
- **Why not chosen**: the acknowledgement belongs to the Input (20-agents.md: queued, delivered, read, acknowledged, and the chat shows the acknowledgement line); building it once in `inputs` serves both agents.

### Alternative B: Ports with in-memory fakes only
- **Approach**: define progress and acknowledgement ports in the tool layer with fakes; leave the real store to `orchestrator` or `ui-timelines`.
- **Pros**: smallest change; no merged spec altered.
- **Cons**: in the running app both tools would accept calls and store nothing.
- **Why not chosen**: a tool that silently drops its write fails the agent's contract; the owning modules exist and the extensions are small.

## Agreed Approach

Progress as a Shaping timeline row, acknowledgement text stored with the Input in `inputs`, the other four tools on the existing Shapings, Requests and session pool services, strict tool arguments in the MCP registry, and Shaping signals wired to open requests. The user approved this over Alternatives A and B.

## Key Decisions

- Progress is a Shaping timeline row `progress` (actor `agent`, text); it alters the `shaping` capability.
- The acknowledgement line is stored with the instruction Input; only the session the Input was delivered to may acknowledge it; it alters the `inputs` capability.
- Tool arguments are strict; registering a loose schema throws; alters `mcp-server` "Registration checks".
- `dispatch_subagent` for the Shaping agent starts scouts only.
- `ask_question` carries no answer-like argument (the registry forbids keys containing "answer"), so a Shaping question offers no own-answer option.
- Shaping signals report Shapings with an open request, so a pending question shows `waiting-for-you`.
- A `question` may have a Shaping subject; it alters the `requests` capability.

## Open Questions

None.
