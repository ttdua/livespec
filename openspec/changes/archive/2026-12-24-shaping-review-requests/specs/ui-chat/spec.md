## MODIFIED Requirements

### Requirement: Threads
A message in the thread of a change SHALL show the change as a reference chip; a message in the thread of a Shaping SHALL show a Shaping label with its title and status, not clickable while no dialog is registered for Shapings. Each orchestrator message in a thread SHALL offer `Reply`; replying SHALL show the thread above the composer with a control to cancel it, and the sent message SHALL be posted as a reply to that message.

#### Scenario: Reply goes to the thread
- **WHEN** the user clicks `Reply` on an orchestrator message in the thread of change `per-ip-cap` and sends `use 429`
- **THEN** the new message shows the thread chip `per-ip-cap`

### Requirement: Routing line
Under each user message the chat SHALL show where the message went, from its current routing: `→ <change>` (a chip of the change) for `attach`, `→ Shaping` for `shape` (the routing record does not hold the Shaping's title), `→ answered` for `reply`, `→ command` for `command`, and `routing…` while it has no routing record. When the message was redirected, the line SHALL say `redirected` and list the earlier routings in its tooltip.

#### Scenario: Attached message
- **WHEN** the user opens the chat holding a message routed `attach` to change `per-ip-cap`
- **THEN** its routing line reads `→` followed by a `per-ip-cap` chip

#### Scenario: Command routing
- **WHEN** the user opens the chat holding a message routed `command`
- **THEN** its routing line reads `→ command`

#### Scenario: Redirected routing
- **WHEN** the user opens the chat holding a message routed `reply` and redirected to `attach` on `per-ip-cap`, and points at its routing line
- **THEN** the line reads `→ per-ip-cap` and `redirected`, and its tooltip lists `→ answered`

#### Scenario: Not routed yet
- **WHEN** the user opens the chat holding a message without a routing record
- **THEN** its routing line reads `routing…` and the message offers no `Redirect`

#### Scenario: Routing arrives live
- **WHEN** the chat is open on a message showing `routing…`, and it is routed `reply`
- **THEN** its routing line reads `→ answered` without a page reload
