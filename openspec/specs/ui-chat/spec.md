# ui-chat Specification

## Purpose

Defines the project chat: the dialog kind `chat` in the dialog stack, opened from the board, any dialog header or `Ctrl/⌘+J` with open-or-return; the conversation with threads, widgets and a routing line per user message with a one-action redirect; the composer with `@` livespec and `#` forge references, drafts and one message per composed text; the related panel (waiting for you, running now, in this conversation); and its remote functions, live versions and request budget.

## Requirements

### Requirement: Chat dialog
The project chat SHALL be the dialog kind `chat` with id the project id, opened in the dialog stack with the breadcrumb title `Chat`. Its main panel SHALL show the conversation and the composer, and its related panel the groups `Waiting for you`, `Running now` and `In this conversation`, in that order. An id that is not a project SHALL show the "Not found" dialog. A new message or routing MUST NOT show "Content changed" on the chat dialog.

#### Scenario: Chat opens from the board
- **WHEN** the user clicks `Chat` on the project board
- **THEN** the chat dialog opens over the board, the URL has `d=chat:<projectId>`, and the related panel shows `Waiting for you`, `Running now` and `In this conversation` in that order

#### Scenario: New message raises no banner
- **WHEN** the chat is open and a message is posted
- **THEN** the chat shows the message and no "Content changed" banner

#### Scenario: Project removed while the chat is open
- **WHEN** the chat of a project is open and the project is removed
- **THEN** the chat shows "Content changed", and after Reload it becomes the "Not found" dialog naming `chat` and that id

#### Scenario: Chat of an unknown project
- **WHEN** the user opens a URL with `d=chat:<id>` for an id with no project
- **THEN** the "Not found" dialog naming `chat` and that id is shown
### Requirement: Opening the chat
The `Chat` action on the project board, the `Chat` dialog action and the global shortcut `Ctrl+J` (`Meta+J` on macOS) SHALL open the chat of the project of the current page through "open or return" of the dialog stack: nothing happens when the chat is the top dialog, the dialogs above it close when it is lower in the stack, and otherwise it opens on top. On a page without a project, the shortcut SHALL do nothing.

#### Scenario: Chat opens over a dialog
- **WHEN** the user opens a spec requirement dialog and clicks its `Chat` action
- **THEN** the chat opens on top and the breadcrumb ends with `Chat`

#### Scenario: Opening the chat returns to it
- **WHEN** the user opens the chat, opens a requirement from it, and presses `Ctrl+J`
- **THEN** the requirement dialog closes and the chat is the top dialog, with one chat in the stack

#### Scenario: Shortcut in the composer
- **WHEN** the user types in the composer and presses `Ctrl+J`
- **THEN** the chat stays the top dialog and the typed text is kept
### Requirement: Composer prefilled from the dialog below
When the chat opens on top of a dialog whose item maps to a reference and the composer is empty, the composer SHALL hold one `@` chip of that item followed by a space. A chip of a spec item, a change, a Shaping or a request SHALL reference the item version the dialog shows. A prefilled chip MUST NOT be saved as the draft until the user edits the composer, so opening the chat later over another dialog prefills that dialog's item instead. Returning to a chat already in the stack SHALL NOT prefill.

#### Scenario: Prefilled chip
- **WHEN** the user opens the chat from the dialog of requirement `Per-IP cap` with an empty draft
- **THEN** the composer holds a `Per-IP cap` chip and the cursor after it

#### Scenario: Draft is kept
- **WHEN** the user has typed `cover the CLI` in the composer, closes the chat, opens a requirement dialog and opens the chat from it
- **THEN** the composer holds `cover the CLI` and no chip was added

#### Scenario: Untouched prefill is replaced
- **WHEN** the user opens the chat from requirement `Per-IP cap`, closes it without typing, and opens the chat from requirement `Retry-After`
- **THEN** the composer holds only a `Retry-After` chip

#### Scenario: Prefilled spec chip is current
- **WHEN** the user opens the chat from the dialog of requirement `Per-IP cap`, which is at version 2, and sends the message
- **THEN** the message's `Per-IP cap` chip shows state `living` and does not say `changed`

#### Scenario: Prefilled Shaping chip is current
- **WHEN** the user opens the chat from the dialog of open Shaping `Rate limits`, which has a recorded finding, and sends the message
- **THEN** until it is routed, the message's `Rate limits` chip shows state `active` and does not say `changed`

#### Scenario: Prefilled change chip is current
- **WHEN** the user opens the chat from the dialog of change `per-ip-cap`, which moved on to phase `define`, and sends the message
- **THEN** until it is routed, the message's `per-ip-cap` chip shows state `phase define` and does not say `changed`

#### Scenario: Prefilled request chip is current
- **WHEN** the user opens the chat from the dialog of an answered question and sends the message
- **THEN** the message's chip of the question shows state `answered` and does not say `changed`

### Requirement: Chat state is kept
The composer draft SHALL be saved as a dialog draft under the key `chat:<projectId>` and restored when the chat opens again, also after a reload. When the draft is too large to save, the composer SHALL keep the text and say the draft is not saved. The conversation's scroll position SHALL be kept per project while the tab is open, also when the chat is closed and opened again: opening it again SHALL bring the same message into view with every message between the loaded pages shown, also when messages arrived while it was closed. Sending a message SHALL clear the draft.

#### Scenario: Draft survives closing
- **WHEN** the user types `cover the CLI` in the composer, closes the chat and opens it again
- **THEN** the composer holds `cover the CLI`

#### Scenario: Scroll position survives closing
- **WHEN** the user scrolls up to an older message, closes the chat and opens it again
- **THEN** the same message is in view

#### Scenario: Message arrives while the chat is closed
- **WHEN** a project has 45 messages, the user scrolls to the top so that all are loaded, closes the chat, a message is posted, and the user opens the chat again
- **THEN** the same message is in view and the control reads `New messages`; after scrolling to the bottom, the conversation shows all 46 messages, each once and in order

#### Scenario: Reopened without a new message
- **WHEN** the user scrolls up to an older message, closes the chat and opens it again, and no message was posted meanwhile
- **THEN** the control reads `Jump to latest`, not `New messages`
### Requirement: Conversation
The conversation SHALL list the project's messages oldest at the top and newest at the bottom, open scrolled to the newest, and load the next older page when the user scrolls to the top. Each message SHALL show its author (`You` or `Orchestrator`), its time and its text with its references as chips. New messages SHALL appear without a reload; when the user is not at the bottom, a `New messages` control SHALL lead to them. The bottom of the conversation is its newest message: the end of the loaded pages MUST NOT count as the bottom while newer messages are not loaded. Whether the view follows a newly arrived message SHALL be decided from the scroll position of the conversation at the moment the message arrives, whether or not the app has already handled the user's latest scroll event, and the new message's own height MUST NOT count as the user leaving the bottom: a view at the bottom follows the message, a view of an empty conversation follows its first message, and a view away from the bottom MUST stay where it is and show the `New messages` control.

#### Scenario: Older messages load on scroll
- **WHEN** the project has 45 messages and the user scrolls to the top of the conversation
- **THEN** the oldest messages are shown above the ones already shown

#### Scenario: New message arrives live
- **WHEN** the chat is open and the orchestrator posts a message
- **THEN** the message appears at the bottom without a page reload

#### Scenario: New messages control
- **WHEN** the chat is scrolled up and a message is posted
- **THEN** a `New messages` control appears, and activating it brings the new message into view

#### Scenario: Message arrives right after the user scrolls up
- **WHEN** the conversation's scroll position is away from the bottom at the moment a message arrives, and the app has not yet handled the scroll event that moved it there
- **THEN** the view does not move to the new message and the `New messages` control appears

#### Scenario: View at the bottom follows
- **WHEN** the conversation is at the bottom and a message several lines tall arrives
- **THEN** the view scrolls to the new message and no `New messages` control appears

#### Scenario: First message of an empty chat follows
- **WHEN** the chat of a project with no messages is open and a message is posted
- **THEN** the view shows the new message and no `New messages` control appears
### Requirement: Threads
A message in the thread of a change SHALL show the change as a reference chip; a message in the thread of a Shaping SHALL show a Shaping label with its title and status, not clickable while no dialog is registered for Shapings. Each orchestrator message in a thread SHALL offer `Reply`; replying SHALL show the thread above the composer with a control to cancel it, and the sent message SHALL be posted as a reply to that message.

#### Scenario: Reply goes to the thread
- **WHEN** the user clicks `Reply` on an orchestrator message in the thread of change `per-ip-cap` and sends `use 429`
- **THEN** the new message shows the thread chip `per-ip-cap`
### Requirement: Sending a message
`Enter` or the `Send` button SHALL send the composer text as a user message; `Shift+Enter` SHALL insert a line break, and `Enter` while a picker is open SHALL choose in the picker. A blank text or one whose stored text (chips included) is over 20000 characters MUST NOT be sent and SHALL show the reason under the composer. After sending, the composer SHALL be empty and, when the view is at the bottom, the message SHALL appear there with `routing…`; when it is not, the view SHALL stay where it is and the control SHALL read `New messages`; a failed send SHALL keep the text and show the error.

#### Scenario: Send a message
- **WHEN** the user types `what is running?` and presses `Enter`
- **THEN** the message `what is running?` appears at the bottom as `You` with `routing…`, and the composer is empty

#### Scenario: Blank message is refused
- **WHEN** the user types only spaces and presses `Enter`
- **THEN** no message is sent and the composer says the message is empty

#### Scenario: Too long message is refused
- **WHEN** the user pastes 20001 characters and presses `Enter`
- **THEN** no message is sent and the composer says the message is too long

#### Scenario: Send while the newest page is not loaded
- **WHEN** the user has scrolled up until the newest page was dropped and sends `use 429`
- **THEN** the composer is empty, the message in view stays in view, and the control reads `New messages`; activating it shows `use 429` at the bottom
### Requirement: One message per composed text
Each composed message SHALL carry one idempotency key, kept across retries of the same text until a send succeeds and renewed when the text changes, so a retry or a double send stores one message and an edited text is stored as sent.

#### Scenario: Retry stores one message
- **WHEN** a send is stored but its response is lost and the client sends again
- **THEN** the project holds one message with that text

#### Scenario: Edited text after a failed send
- **WHEN** a send fails, the user edits the text and sends again
- **THEN** the stored message holds the edited text
### Requirement: Livespec references in the composer
Typing `@` at the start of a word SHALL open a picker that searches the project's references with the typed text, with the kind prefixes of the reference search. Each result SHALL show its kind, path, title and state. `Up`, `Down`, `Enter`, `Tab` and a click SHALL choose a result, which replaces the typed `@` text with a chip; `Esc` SHALL close the picker only. A chip SHALL be removed as a whole by one `Backspace` after it. Text typed as `@name` without choosing a result SHALL stay plain text. Issues and pull requests SHALL be listed only with a kind prefix of issues (`is:`) or pull requests (`pr:`), showing `#<number>` as their path; a chosen one SHALL become the same chip as in the `#` picker.

#### Scenario: Choose a request
- **WHEN** the user types `@Def` and chooses request `Define gate (2)` in the picker
- **THEN** the composer shows a `Define gate (2)` chip in place of `@Def`

#### Scenario: Kind prefix
- **WHEN** the user types `@rq:def`
- **THEN** the picker lists only requests

#### Scenario: Escape closes the picker only
- **WHEN** the user has the picker open and presses `Esc`
- **THEN** the picker closes and the chat stays open

#### Scenario: Chip removed as a whole
- **WHEN** the user has the cursor right after a chip and presses `Backspace`
- **THEN** the whole chip is removed

#### Scenario: Issue found with its prefix
- **WHEN** issue 12 `Rate limit bug` has a stored copy and the user types `@is:rate` and chooses it
- **THEN** the composer shows the chip `#12 Rate limit bug`

#### Scenario: Choose a Shaping
- **WHEN** the user types `@sh:rate` in a project with Shaping `Rate limits` and chooses it in the picker
- **THEN** the composer shows a `Rate limits` chip in place of the typed text
### Requirement: Forge references in the composer
Typing `#` at a word start SHALL open a picker of the repository's issues and pull requests: no text or digits list the open items filtered by number, other text searches the forge. Results SHALL show `#<number>`, `issue` or `PR`, title and state. A chosen result SHALL become a chip with kind `issue` or `pull-request`, the number as id, version 1, label `#<number> <title>`; typed `#<number>` stays text. Without a usable forge connection the picker SHALL say `Forge not connected`.

#### Scenario: Issues and pull requests together
- **WHEN** the repository has open issue 12 and open pull request 30 and the user types `#`
- **THEN** the picker lists both, marked `issue` and `PR`

#### Scenario: Choose a pull request
- **WHEN** the user types `#30`, chooses pull request 30 `Add Retry-After header` and sends the message
- **THEN** the message shows a pull request chip `#30 Add Retry-After header`

#### Scenario: Typed number stays text
- **WHEN** the user types `#99 is related`, without choosing a result, and sends it
- **THEN** the message shows the text `#99 is related` with no chip

#### Scenario: No forge connection
- **WHEN** the user types `#` in a project whose connection cannot serve its repository
- **THEN** the picker says `Forge not connected`
### Requirement: Forge picker failures
When the project's connection exists but the forge cannot be read, the `#` picker SHALL say `Forge unavailable`, not `Forge not connected`.

#### Scenario: Forge read fails
- **WHEN** the user types `#` and the project's forge answers with an error other than a missing connection
- **THEN** the picker says `Forge unavailable`
### Requirement: Widgets
An orchestrator message's widgets SHALL render below its text, each showing its item's current title and state (for an issue or pull request, those of its stored copy), and SHALL update when the item changes while the chat is open. A card SHALL open its item as a reference chip does. A widget of a kind without a card SHALL render as a reference chip.

#### Scenario: Widget shows the current state
- **WHEN** the user opens the chat holding a widget of change `per-ip-cap` posted while it was in `define`, and the change is now in `build`
- **THEN** the card shows `per-ip-cap` in `build`

#### Scenario: Widget updates live
- **WHEN** the chat is open on a widget of request `Define gate (2)` and the request is answered
- **THEN** the card shows `answered` without a page reload

#### Scenario: Widget of an abandoned change
- **WHEN** the user opens the chat holding a widget of change `per-ip-cap`, which was abandoned
- **THEN** the card shows `per-ip-cap` and `abandoned`

#### Scenario: Issue card updates live
- **WHEN** the chat is open on a card of issue 12 in state `open` and its stored copy changes to `closed`
- **THEN** the card shows `closed` without a page reload
### Requirement: Widget cards
A widget of a change SHALL render as a Change card (name and state; for a change that is not closed also its status line and number of requests waiting for the user), of a request as a Request card (kind, ask, state), and of an issue or pull request as an Issue or PR card that shows what a forge reference chip of the item shows (number, title, state).

#### Scenario: Change card content
- **WHEN** the user opens the chat holding a widget of change `per-ip-cap`, started in `build` with one request waiting
- **THEN** the card shows `per-ip-cap`, `phase build` and `1 waiting`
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
### Requirement: Related panel
The related panel SHALL show, live: `Waiting for you`, requests waiting for the user (ask, why now); `Running now`, started open changes and open Shapings with their status line; and `In this conversation`, every item referenced by a chip, widget or change thread of the loaded messages, once, grouped by kind, as reference chips. Rows of the first two groups SHALL show the title and status read with the panel and open the item's dialog when its kind has one. An empty group reads `None`.

#### Scenario: Waiting request is listed
- **WHEN** the user opens the chat of a project with a request `Define gate (2)` waiting for the user
- **THEN** `Waiting for you` lists `Define gate (2)` with its why now

#### Scenario: Running now
- **WHEN** the user opens the chat of a project with started change `per-ip-cap` in `build`, a merged change and an open Shaping `Rate limits`
- **THEN** `Running now` lists `per-ip-cap` with its status line and `Rate limits`, and not the merged change

#### Scenario: Empty groups
- **WHEN** the user opens the chat of a project with no messages, no running work and no waiting request
- **THEN** each of the three groups reads `None`

#### Scenario: Referenced items are listed once
- **WHEN** the user opens the chat where two loaded messages reference change `per-ip-cap` and one references issue 12
- **THEN** `In this conversation` lists `per-ip-cap` once under changes and `#12` under issues

#### Scenario: Waiting list updates live
- **WHEN** the chat is open and a request of the project is opened
- **THEN** it appears in `Waiting for you` without a page reload
### Requirement: Related panel without messages
When the page of messages cannot be read, `In this conversation` SHALL say `Unavailable` while `Waiting for you` and `Running now` still show.

#### Scenario: Messages unavailable
- **WHEN** the chat opens and reading its messages fails
- **THEN** the related panel still shows `Waiting for you` and `Running now`, and `In this conversation` says `Unavailable`
### Requirement: Chat remote functions
The chat SHALL use only `features/chat/remote/` and the shared reference functions of `ui-shell-dialogs` (`resolveRef`, `resolveForgeItem`, `refreshForgeItems`): `getMessages` (`query`, at most 30 messages with routing: the newest ones, or those older or newer than a position), `getNewestId` (`query`, the id of the project's newest message), `watchChat` (`query.live`, versions only), `getRelated` (`query`), `searchRefs`, `searchForge` (`query` per text), `sendMessage` (`form`), `redirectMessage` (`command`), `answerQuestion` (`command`, the question's message id and the index of the choice). Each argument MUST have a Valibot schema; each call MUST check the project exists and SHALL be traced as `remote:<file>/<name>`.

#### Scenario: Unknown project is refused
- **WHEN** `getMessages` is called with a project id that does not exist
- **THEN** the call fails with status 404 and no message is read

#### Scenario: Live stream yields versions only
- **WHEN** a message is posted while `watchChat` is open
- **THEN** the stream yields a new version value and no message content

#### Scenario: Live stream stops on disconnect
- **WHEN** the client closes `watchChat`
- **THEN** the stream's event subscription is removed

#### Scenario: Newer messages from a position
- **WHEN** a project has 70 messages, the client reads the newest page, the page before it, and then the messages newer than the `previous` position of the second page
- **THEN** the third read returns the same 30 messages as the first

#### Scenario: Unknown question is refused
- **WHEN** `answerQuestion` is called with the id of a message that is not a question of the project
- **THEN** the call fails with status 404 and no routing changes
### Requirement: Chat mutations declare their refreshes
`sendMessage` SHALL refresh the newest loaded `getMessages` page the client names and reconnect `watchChat` in the same request; the client SHALL name no page when the newest page is not loaded. When the view is at the bottom and the message does not fit the named page, the page that follows it is read by one more request. `redirectMessage` and `answerQuestion` SHALL each apply an override of the message's routing on the client, refresh the loaded `getMessages` pages the client names and reconnect `watchChat`, in the same request. A page that took the place of a named page while the mutation ran SHALL be read once after it, also when the mutation was refused.

#### Scenario: Send refreshes in the same request
- **WHEN** the client sends a message with `sendMessage` from a chat that was not scrolled up
- **THEN** the response carries the refreshed newest page of `getMessages` and no separate `getMessages` request follows

#### Scenario: Redirect refreshes in the same request
- **WHEN** the client redirects a message with `redirectMessage`
- **THEN** the routing line changes before the response, and the response carries the refreshed page holding the message

#### Scenario: Scroll up during a send
- **WHEN** a send is running, the user scrolls to the top so that an older page loads, and the send then succeeds
- **THEN** the message in view stays in view and the control reads `New messages`; activating it shows the sent message at the bottom, without a reload

#### Scenario: Pick refreshes in the same request
- **WHEN** the client picks a choice with `answerQuestion`
- **THEN** the buttons are disabled before the response, and the response carries the refreshed pages holding the question and its message
### Requirement: Forge chips are not refreshed by livespec events
Livespec events that refresh widgets and the related panel MUST NOT refresh forge chips already resolved and MUST NOT read the forge. The event `forge-item.changed` SHALL refresh the forge chips of the loaded messages and MUST NOT refresh the related panel or livespec chips; several such events SHALL lead to at most one running and one following batch. Forge chips first shown by the opened chat, a send, a newly arrived message or another loaded page SHALL be resolved in one forge batch per render.

#### Scenario: Change event does not read the forge
- **WHEN** the chat shows a forge chip and a `change.started` event of the project is published
- **THEN** the related panel refreshes and the forge is not read

#### Scenario: New forge chip is resolved once
- **WHEN** the chat is open and an orchestrator message with two forge chips without copies arrives
- **THEN** both items are read from the forge in one read
### Requirement: Chat requests do not grow with content
Rendering the chat SHALL make the same number of remote requests and the same number of service calls whether the page holds 1 message or 30, with or without chips, widgets and forge chips: one `getMessages` per loaded page (one page for a chat opened at its newest message, at most 5 for a chat opened again at a remembered position), at most one `getNewestId`, one `getRelated`, at most one reference resolution batch and at most one forge batch per render. Rendering MUST NOT read the forge. After the render, the items without a copy or with an old one SHALL be asked for in one refresh request per 100 items, each with one forge read. The chat MAY resolve its forge chips again after copies changed, without a forge read.

#### Scenario: One and thirty messages
- **WHEN** the chat renders a page with 1 message and again a page with 30 messages holding 40 chips of 4 kinds, 10 widgets and 5 forge chips, both with fresh copies of their forge items
- **THEN** both renders make the same number of remote requests and the same number of `listMessages`, `resolveMany` and forge read calls

#### Scenario: Items without copies cost one refresh
- **WHEN** the chat renders a page whose 5 forge chips name 5 items without copies
- **THEN** one refresh request with the 5 items is sent and the forge is read once

### Requirement: Spec items in the composer
The `@` picker SHALL offer the project's living capabilities, requirements, scenarios and documents.

#### Scenario: Choose a requirement
- **WHEN** the user types `@req:per-ip` and chooses requirement `Per-IP cap`, whose path is `rate-limit`
- **THEN** the composer shows a `Per-IP cap` chip in place of the typed text

#### Scenario: Choose a scenario
- **WHEN** the user types `@sc:per-ip` in a project whose requirement `Per-IP cap` has scenario `Per-IP cap holds`
- **THEN** the picker lists only that scenario, with path `rate-limit › Per-IP cap`, and choosing it puts its chip in the composer

### Requirement: Forge items of a sent message
After a message with issue or pull request chips is sent, those chips SHALL show the item's current state on the forge without a reload, whatever the age of the stored copies. Sending MUST NOT wait for the forge, and a forge that cannot be read MUST NOT fail the send.

#### Scenario: Sent chip shows the new state
- **WHEN** the user sends a message with the chip of issue 12, whose copy says `open` and is less than a minute old, and the issue was closed on the forge since
- **THEN** the message appears and its chip changes to `closed` without a reload

#### Scenario: Earlier chip of the same item
- **WHEN** an earlier message shows the chip of issue 12 as `open`, the issue was closed on the forge since, and a message with a chip of issue 12 is sent
- **THEN** both chips change to `closed` without a reload

#### Scenario: Send with an unreadable forge
- **WHEN** a message with the chip of issue 12 is sent and the forge cannot be read
- **THEN** the message is stored and its chip shows what is known about issue 12

### Requirement: Redirect search states
While a search of `Send to change…` or `Add to Shaping…` has no answer yet, the menu SHALL read `Searching…`; when the search fails it SHALL read `Search unavailable`. It SHALL read `No open change` or `No open Shaping` only when there is an answer, or no search was needed, and nothing is left to offer.

#### Scenario: Redirect search is running
- **WHEN** the user types a text in the search box of `Add to Shaping…` and the answer has not arrived
- **THEN** the menu reads `Searching…` and not `No open Shaping`

#### Scenario: Redirect search fails
- **WHEN** the user chooses `Send to change…` and the search request fails
- **THEN** the menu reads `Search unavailable` and not `No open change`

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

### Requirement: Bounded conversation pages
The conversation SHALL keep at most 5 pages of 30 messages loaded, adjacent and without a missing or repeated message. Scrolling to either end of the loaded messages SHALL load the next page in that direction when there is one, and SHALL drop the page at the other end when 5 pages are loaded. The newest page counts as loaded while no message newer than the loaded ones exists.

#### Scenario: Chat of 1 000 messages end to end
- **WHEN** a project has 1 000 messages and the user scrolls from the newest to the oldest and back to the newest
- **THEN** at most 5 pages are loaded at any time, and every message was shown

#### Scenario: Dropped pages load again
- **WHEN** a project has 200 messages, the user scrolls to the oldest message and then down to the newest
- **THEN** the oldest message is no longer loaded and the newest message is in view

### Requirement: View while pages load
Loading and dropping pages MUST NOT move the message in view, also when the user scrolls while a page loads. A page that cannot be read SHALL leave the conversation as it is, and scrolling away from that end and back SHALL try again.

#### Scenario: View stays while a page is dropped
- **WHEN** 5 pages are loaded and the user scrolls to the top so that an older page loads
- **THEN** the message that was at the top of the view stays at the same place, and at most 150 messages are loaded

#### Scenario: Scroll away while a page loads
- **WHEN** 5 pages are loaded, the user scrolls to the top so that an older page is being loaded, and scrolls to the bottom before it arrives
- **THEN** the messages in view stay in view and stay loaded

#### Scenario: Page cannot be read
- **WHEN** the user scrolls to the top, the next older page cannot be read, and the user scrolls down and to the top again
- **THEN** the loaded messages stay shown, and the older page is loaded on the second try

### Requirement: Live changes read loaded pages only
A live change MUST read only loaded pages, each at most once. The one exception is a new message that arrives while the view is at the bottom and does not fit the newest loaded page: the next newer page, which holds it, is read too. A change that arrives while a page is being loaded SHALL show in that page, which MAY be read once more for it. While the newest page is not loaded, a new message MUST NOT read a page; reading the newest id (`getNewestId`) is not a page read.

#### Scenario: Routing change refreshes loaded pages only
- **WHEN** a project has 200 messages, 5 pages are loaded and a message is routed
- **THEN** at most 5 `getMessages` requests follow

#### Scenario: New message while reading history
- **WHEN** the newest page is not loaded and a message is posted
- **THEN** the message in view stays in view, no `getMessages` request follows, and the control reads `New messages`

#### Scenario: Message arrives while the newest page loads
- **WHEN** the newest page is not loaded, the user scrolls down so that it is being loaded, and a message is posted before it arrives
- **THEN** the conversation shows that message after its other messages, without a further event

### Requirement: Way back to the newest message
While the newest message is not in view because the user is away from the bottom, the chat SHALL show one control. It SHALL read `New messages` when a message exists that is newer than the newest one at the time the view was last at the bottom, also when the chat was closed in between, and `Jump to latest` otherwise. Activating it SHALL bring the newest message into view and keep only the newest page loaded. At the bottom the control MUST NOT show.

#### Scenario: Jump to latest after reading history
- **WHEN** a project has 120 messages, the user scrolls up past three pages and activates `Jump to latest`
- **THEN** the newest message is in view, at most 30 messages are loaded, and the control is gone

#### Scenario: Jump while the newest page is not loaded
- **WHEN** a project has 200 messages, the user scrolls to the oldest one and activates `Jump to latest`
- **THEN** the newest message is in view and at most 30 messages are loaded

#### Scenario: No control at the bottom
- **WHEN** the chat opens at its newest message
- **THEN** neither `Jump to latest` nor `New messages` shows
