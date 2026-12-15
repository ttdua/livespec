## Why

Every message the user writes in a project's chat must go through one orchestrator that decides where it goes, and every chat message the user reads must come from it (D6). Today the workbench has routing records (`inputs`), the routing skill (`role-prompts`) and the services the orchestrator acts on (changes, Shapings, requests), but nothing that stores the chat, runs the orchestrator, or connects a message to a routing decision. Without it, `ui-chat` (#52) is blocked and no user message can reach a change.

## What Changes

- New package `@livespec/orchestrator`: project chat messages, one pi-durable conversation per project in its own SQLite file `orchestrator.db` in the data directory (tables prefixed `pi_`), isolated from the pi on the machine (no `~/.pi` config, no environment keys, only livespec's extension), with a fixed `low` thinking level.
- In-process tools `route_message`, `post_chat_message`, `run_user_command` and `request_scope_decision`, registered in the livespec tool registry for role `orchestrator`, plus the shared read tools; no code, shell, edit or file tool.
- Waking: a top-level user message or a relay (a change report the user must see) wakes the conversation; a notice is written into it without waking it; no tool waits.
- A reply in the thread of a change is recorded by the application as `attach` and forwarded verbatim without the model; a message a main agent hands back is routed again as a redirect.
- Model availability is checked at each wake through an `OrchestratorModelSource` port (reasons `not-in-pool`, `unknown-provider`, `no-credential`); an unavailable model produces one chat message and the messages wait for the next wake. Until `orchestrator-providers` (#194) lands, the app wires a source that reports every model unavailable.
- The chat list read for the UI: messages of a project paged by cursor, each with its routing record and widget references, with a fixed number of store queries.
- New domain event `chat.message-posted`.

**Session bindings**
- From: a binding's subject is a Shaping or a change, for every role.
- To: a binding of role `orchestrator` has the project as its subject; every other role keeps a Shaping or change subject.
- Reason: the orchestrator calls the registry in-process for a whole project, not for one Shaping or change.
- Impact: non-breaking; token issuing still refuses role `orchestrator` and now also refuses a project subject.

**Status tool**
- From: `get_status` describes a Shaping or change subject.
- To: it also describes a project subject (open requests, open changes and Shapings) for the orchestrator.
- Reason: the orchestrator is offered `get_status` and is bound to a project.
- Impact: non-breaking; worker statuses unchanged.

## Capabilities

### New Capabilities
- `orchestrator`: project chat messages, the per-project pi-durable orchestrator, its tools, waking, relays and notices, model availability, and the chat list read.

### Modified Capabilities
- `domain-contracts`: the domain event catalog gains `chat.message-posted`.
- `mcp-server`: session bindings allow a project subject for role `orchestrator`; `get_status` describes a project subject.

## Impact

- New package `packages/orchestrator` (root, `./server`, `./testing` entries), migration module `orchestrator`.
- `packages/contracts`: event catalog entry and payload.
- `packages/inputs`: new exports `recordInUnit` and `redirectInUnit` (routing writes inside a caller transaction); no requirement change.
- `packages/mcp`: `SessionBinding` subject union and its validation; project status shape.
- `apps/web` composition root: binds the orchestrator service, the harness lifetime (open on start, close on dispose), the tool registration and the event subscriptions for relays and notices.
- Dependencies: `@earendil-works/pi-durable`, `@earendil-works/pi-ai`, `@earendil-works/chord` and `@earendil-works/pi-schema` at the versions already pinned in the workspace (1.8.0); no new third-party package.
- Follow-up, out of scope: change `orchestrator-providers` (#194) (provider registry, credentials, custom OpenAI- and Anthropic-compatible providers such as Command Code) implements `OrchestratorModelSource`; chat remote functions and screens belong to `ui-chat`; orchestrator usage capture (`pi.usage`) belongs to usage metrics.
