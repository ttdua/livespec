## Design Summary

The per-project orchestrator (issue #44): one pi-durable conversation per project, which routes every user chat message, writes every chat message to the user and acts only through livespec tools. Scope, decisions and acceptance criteria come from the issue and its linked design sections (`01-workflow.md` §9, `20-agents.md` "Chat messages (decided)" and "Revised routing proposal", `30-platform.md` §2 "Orchestrator"). This brainstorm confirms that design and settles the gaps raised on the issue by `model-pools` (comment on #44) and by the user in this session.

### What the change delivers

- **A new package `@livespec/orchestrator`** (capability `orchestrator`) that owns:
  - the pi-durable harness in its own SQLite file in the data directory (tables prefixed `pi_`; changed from the shared file during apply, see design D13), with one root conversation per project, reopened after a restart and resumed where it stopped;
  - the project chat messages (user and orchestrator authors, widget references, an optional thread subject), stored in its own tables;
  - the in-process tools `route_message`, `post_chat_message`, `run_user_command` and `request_scope_decision`, plus the shared read tools `get_status`, `read_item`, `search_project` and `read_forge` from `@livespec/mcp`, all checked against current state;
  - waking: the conversation is woken by user messages and by change reports (relays); notices are written into the conversation without waking it; no tool ever waits or parks;
  - the list read for the UI (`30-platform.md` §1b): the chat messages of a project, paged by cursor, each with its routing record and its widget references, in one call with a fixed number of store queries.
- **Acceptance criteria (from the issue):** every user message gets exactly one routing record; a forwarded message reaches the change verbatim; the orchestrator has no code, shell or edit tool.

### Existing requirements this builds on (not changed)

- `inputs` › "Routing records", "Routing redirects", "List routing records", "Routing events": the routing log already stores decision, reason, evidence and `attach` target, with `already-routed` refusing a second record. `route_message` records through it; this change adds no routing table.
- `inputs` › "Enqueue an Input", "Acknowledge an instruction": an `attach` enqueues an `instruction` Input to the change's main session; the main agent's one-line acknowledgement stays the main agent's.
- `mcp-server` › "Session bindings" (role `orchestrator` gets no token; it uses the registry in-process), "No decision parameters", "No scope parameters", "Call dispatch order", "Shared read tools".
- `role-prompts` › "Core livespec skills" (`livespec-routing`) and "Role prompt": the orchestrator's prompt and routing skill come from `@livespec/prompts`.
- `change-lifecycle` › "Scope rule", "Pause and Resume", "Interrupt", "Priority and slot order": what `run_user_command` and `request_scope_decision` call.
- `shaping` › "Opening a Shaping", "Adding sources": what a `shape` decision does.
- `requests` › "Request kinds and subjects" (`scope-decision`).
- `model-pools` › "Orchestrator pool": the model choice per project (`orchestratorModel`, agent id `pi-ai`).
- `project-settings` › "Project settings defaults" (`orchestratorModel` has no default).

No specified requirement of another capability is altered by this change.

### Settled in this session

1. **Isolation from the pi on the machine.** The orchestrator's pi-durable runs fully apart from the pi that pi-acp starts: it reads nothing from `~/.pi` (auth, models, settings, extensions, skills), takes no API key from environment variables, and installs no extension but livespec's own. Its models and credentials come only from livespec's orchestrator configuration.
2. **Providers beyond pi-ai's catalog** (Command Code, any OpenAI-compatible or Anthropic-compatible endpoint) are **a separate change, `orchestrator-providers` (#194)**, which modifies `model-pools`: a livespec-owned provider registry (built-in pi-ai providers and custom providers on the `openai-completions`, `openai-responses` or `anthropic-messages` wire, with base URL, headers and models), the pool checked against that registry instead of pi-ai's static catalog, and API keys stored in a livespec file in the data directory (mode `0600`, never returned to the browser). This change consumes that work only through a port with an in-memory fake.
3. **Unavailable model** (gap 1 on #44): checked at every wake, right before work is handed to the model. When the project's model cannot be used (no credential, unknown provider, not in the pool), the user's message is still stored and routed nothing yet; the application writes one chat message saying the orchestrator is unavailable and why; the next wake tries again.
4. **Effort** (gap 2): a fixed `low` thinking level for the orchestrator; no new setting and no pool attribute.
5. **Model removed from the pool** (gap 3): treated as unavailable (point 3). Validating `orchestratorModel` against the pool when a project is added or changed, and warning before removing a model in use, belong to `orchestrator-providers` (#194) / `project-settings`, not here.
6. **Reply in a thread.** A user message in the thread of a change goes straight to that change, as the routing skill says. To keep "every user message gets exactly one routing record", the application records it itself as `attach` to that change with reason "reply in thread" and the message text as evidence, and forwards it verbatim without asking the model. When the main agent hands it back as beyond scope, it is treated as a top-level message and routed again by the orchestrator, recorded as a redirect.

## Alternatives Considered

### Alternative A: Reuse the pi on the machine (`~/.pi` auth and models) for the orchestrator
- **Approach**: build the orchestrator's pi-ai `Models` from the user's pi configuration and environment keys.
- **Pros**: no configuration in livespec; every provider the user logged into works at once.
- **Cons**: the orchestrator's behaviour depends on the user's personal pi setup and changes when it changes; providers pi-ai does not know (Command Code, custom endpoints) are still impossible; credentials are shared with worker agents.
- **Why not chosen**: the user requires the orchestrator to be isolated from the machine's pi, config included.

### Alternative B: Build the provider registry inside this change
- **Approach**: add custom providers and the credential file to `orchestrator`, modifying `model-pools` in the same change.
- **Pros**: one change; the orchestrator works with Command Code on merge.
- **Cons**: one large PR crossing module boundaries; `model-pools` behaviour reviewed inside an orchestrator change.
- **Why not chosen**: the user chose a separate change (`orchestrator-providers` (#194)).

### Alternative C: Route thread replies outside the routing log
- **Approach**: deliver thread replies straight to the change with no routing record.
- **Pros**: no record the model did not decide.
- **Cons**: breaks the acceptance criterion "every user message gets exactly one routing record"; the chat could not show where the message went or offer a redirect.
- **Why not chosen**: conflicts with the issue's acceptance criteria.

## Agreed Approach

The orchestrator package as scoped in the issue, isolated from the machine's pi, with model resolution behind a port: this change ships the port, an in-memory fake and the orchestrator behaviour (harness, chat messages, tools, waking, list read); `orchestrator-providers` (#194) later supplies the real provider registry and credential store behind the same port. Thread replies are recorded by the application as `attach`; unavailable models are reported in the chat at wake time; effort is fixed at `low`.

## Key Decisions

- New capability `orchestrator`, new package `@livespec/orchestrator`, own migration module for chat messages; routing stays in `@livespec/inputs`.
- The orchestrator reads no pi configuration from the machine and no provider key from the environment; it installs only livespec's extension, so it has no code, shell, edit or file tool.
- Provider registry and credentials: separate change `orchestrator-providers` (#194) (modifies `model-pools`); consumed here through a port with a fake.
- Model availability is checked at every wake; an unavailable model produces one chat message and no routing, retried on the next wake.
- Orchestrator thinking level is fixed at `low`.
- Thread replies are recorded as `attach` by the application and forwarded verbatim without the model.
- No tool parks or waits; notices never wake the conversation.

## Open Questions

- `orchestrator-providers` is tracked in #194; until it merges, the composition root wires the port to an adapter that reports every model as unavailable (no credentials), so the orchestrator is fully testable with the fake but not usable end to end against a real provider.
