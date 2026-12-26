## ADDED Requirements

### Requirement: Question choices
A question of the orchestrator SHALL show its choices as buttons below its text, in their order: `Add to <change name>`, `Add to <Shaping title>`, `Open a Shaping: <title>` or `Just answer`. A click SHALL send the pick and disable the buttons at once. On refusal the buttons SHALL be enabled again and the reason shown below them.

#### Scenario: Pick a change
- **WHEN** the user clicks `Add to per-ip-cap` under the question about `also limit the login endpoint`
- **THEN** that message's routing line reads `→ per-ip-cap`, and the buttons are disabled with `Add to per-ip-cap` marked as chosen

#### Scenario: Pick a new Shaping
- **WHEN** the user clicks `Open a Shaping: Login limits`
- **THEN** the message's routing line reads `→ Shaping`, and the Shapings view lists `Login limits`

#### Scenario: Pick is refused
- **WHEN** the user clicks `Add to per-ip-cap` after that change was merged
- **THEN** the reason `change closed` is shown under the question and its buttons can be clicked again

#### Scenario: Questions add no request
- **WHEN** the chat renders a page with one question and again a page with 10 questions about changes and Shapings
- **THEN** both renders make the same number of remote requests

### Requirement: Settled questions
A question that is not open SHALL show its buttons disabled. A settled one SHALL show the chosen button marked as chosen for sight and for assistive technology. A question settled by a target that is not among its choices SHALL show no chosen button. The state SHALL update while the chat is open.

#### Scenario: Settled through the menu
- **WHEN** the user redirects the message with `Send to change…` to a change that is not among the choices
- **THEN** the question's buttons are disabled and none is marked as chosen

#### Scenario: Question arrives live
- **WHEN** the chat is open and the orchestrator asks a question
- **THEN** the question and its buttons appear without a page reload

## MODIFIED Requirements

### Requirement: Routing line
Under each user message the chat SHALL show where the message went, from its current routing: `→ <change>` (a chip of the change) for `attach`, `→ Shaping` for `shape` (the routing record does not hold the Shaping's title), `→ answered` for `reply`, `→ command` for `command`, `waiting for your choice` while the question about the message is open, and `routing…` while it has no routing record. When the message was redirected, the line SHALL say `redirected` and list the earlier routings in its tooltip.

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

#### Scenario: Waiting for a choice
- **WHEN** the user opens the chat holding a message whose question is open
- **THEN** its routing line reads `→ waiting for your choice`, and the message offers `Redirect`

### Requirement: Redirect a message
Each routed user message SHALL offer `Redirect`: `Send to change…` (changes not closed), `Open a Shaping` (title), `Add to Shaping…` (open Shapings), `Just answer`; an option equal to the current routing is disabled, except `Just answer` while the question about the message is open. Choosing one SHALL show the new routing at once and send the orchestrator's user redirect; on refusal the line returns to the stored routing with the reason. An unrouted message offers no `Redirect`; a redirect undoes no earlier Input or command.

`Add to Shaping…` SHALL offer a search box above its list. While the box is blank the list SHALL hold every open Shaping of the project; with a text it SHALL hold the open Shapings among the first 20 results of the reference search for Shapings, in their order. It MUST NOT offer a closed Shaping.

#### Scenario: Redirect to a change
- **WHEN** the user redirects a message routed `reply` with `Send to change…` to started change `per-ip-cap`
- **THEN** the routing line reads `→ per-ip-cap` and `redirected`

#### Scenario: Redirect to a new Shaping
- **WHEN** the user redirects a message routed `attach` with `Open a Shaping` titled `Per-user limits`
- **THEN** the routing line reads `→ Shaping` and `redirected`, and the Shapings view lists `Per-user limits`

#### Scenario: Redirect to an open Shaping
- **WHEN** the user redirects a message with `Add to Shaping…` to open Shaping `Rate limits`
- **THEN** the routing line reads `→ Shaping` and `redirected`

#### Scenario: Just answer
- **WHEN** the user redirects a message routed `attach` with `Just answer`
- **THEN** the routing line reads `→ answered` and `redirected`

#### Scenario: Current routing is disabled
- **WHEN** the user opens `Redirect` on a message routed `shape`
- **THEN** `Open a Shaping` and `Add to Shaping…` are disabled

#### Scenario: Refused redirect
- **WHEN** a redirect to a change is sent after that change was merged
- **THEN** the routing line shows the stored routing again with the reason `change closed`

#### Scenario: Blank search lists every open Shaping
- **WHEN** a project has open Shapings `Rate limits` and `Login review` and declined Shaping `Old idea`, and the user chooses `Add to Shaping…` on a message routed `reply`
- **THEN** `Rate limits` and `Login review` are listed and `Old idea` is not

#### Scenario: Search the open Shapings
- **WHEN** a project has open Shapings `Rate limits` and `Login review`, and the user chooses `Add to Shaping…` on a message routed `reply` and types `rate limts`
- **THEN** only `Rate limits` is listed, and choosing it makes the routing line read `→ Shaping` and `redirected`

#### Scenario: Closed Shaping is not found
- **WHEN** a project has declined Shaping `Old idea` and open Shapings that do not match, and the user chooses `Add to Shaping…` on a message routed `reply` and types `idea`
- **THEN** no Shaping is listed and the menu reads `No open Shaping`

#### Scenario: Just answer while a question is open
- **WHEN** the user opens `Redirect` on a message whose question is open and chooses `Just answer`
- **THEN** the routing line reads `→ answered` and the question's buttons are disabled

### Requirement: Chat remote functions
The chat SHALL use only `features/chat/remote/` and the shared reference functions of `ui-shell-dialogs` (`resolveRef`, `resolveForgeItem`, `refreshForgeItems`): `getMessages` (`query`, at most 30 messages with routing), `watchChat` (`query.live`, versions only), `getRelated` (`query`), `searchRefs`, `searchForge` (`query` per text), `sendMessage` (`form`), `redirectMessage` (`command`), `answerQuestion` (`command`, the question's message id and the index of the choice). Each argument MUST have a Valibot schema; each call MUST check the project exists and SHALL be traced as `remote:<file>/<name>`.

#### Scenario: Unknown project is refused
- **WHEN** `getMessages` is called with a project id that does not exist
- **THEN** the call fails with status 404 and no message is read

#### Scenario: Live stream yields versions only
- **WHEN** a message is posted while `watchChat` is open
- **THEN** the stream yields a new version value and no message content

#### Scenario: Live stream stops on disconnect
- **WHEN** the client closes `watchChat`
- **THEN** the stream's event subscription is removed

#### Scenario: Unknown question is refused
- **WHEN** `answerQuestion` is called with the id of a message that is not a question of the project
- **THEN** the call fails with status 404 and no routing changes

### Requirement: Chat mutations declare their refreshes
`sendMessage` SHALL refresh the first page of `getMessages` and reconnect `watchChat` in the same request. `redirectMessage` and `answerQuestion` SHALL each apply an override of the message's routing on the client, refresh the loaded `getMessages` pages the client names and reconnect `watchChat`, in the same request.

#### Scenario: Send refreshes in the same request
- **WHEN** the client sends a message with `sendMessage`
- **THEN** the response carries the refreshed first page of `getMessages` and no separate `getMessages` request follows

#### Scenario: Redirect refreshes in the same request
- **WHEN** the client redirects a message with `redirectMessage`
- **THEN** the routing line changes before the response, and the response carries the refreshed page holding the message

#### Scenario: Pick refreshes in the same request
- **WHEN** the client picks a choice with `answerQuestion`
- **THEN** the buttons are disabled before the response, and the response carries the refreshed pages holding the question and its message
