## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Chat remote functions
The chat SHALL use only `features/chat/remote/` and the shared reference functions of `ui-shell-dialogs` (`resolveRef`, `resolveForgeItem`, `refreshForgeItems`): `getMessages` (`query`, at most 30 messages with routing), `watchChat` (`query.live`, versions only), `getRelated` (`query`), `searchRefs`, `searchForge` (`query` per text), `sendMessage` (`form`), `redirectMessage` (`command`). Each argument MUST have a Valibot schema; each call MUST check the project exists and SHALL be traced as `remote:<file>/<name>`.

#### Scenario: Unknown project is refused
- **WHEN** `getMessages` is called with a project id that does not exist
- **THEN** the call fails with status 404 and no message is read

#### Scenario: Live stream yields versions only
- **WHEN** a message is posted while `watchChat` is open
- **THEN** the stream yields a new version value and no message content

#### Scenario: Live stream stops on disconnect
- **WHEN** the client closes `watchChat`
- **THEN** the stream's event subscription is removed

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

### Requirement: Widget cards
A widget of a change SHALL render as a Change card (name and state; for a change that is not closed also its status line and number of requests waiting for the user), of a request as a Request card (kind, ask, state), and of an issue or pull request as an Issue or PR card that shows what a forge reference chip of the item shows (number, title, state).

#### Scenario: Change card content
- **WHEN** the user opens the chat holding a widget of change `per-ip-cap`, started in `build` with one request waiting
- **THEN** the card shows `per-ip-cap`, `phase build` and `1 waiting`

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

### Requirement: Forge chips are not refreshed by livespec events
Livespec events that refresh widgets and the related panel MUST NOT refresh forge chips already resolved and MUST NOT read the forge. The event `forge-item.changed` SHALL refresh the forge chips of the loaded messages and MUST NOT refresh the related panel or livespec chips; several such events SHALL lead to at most one running and one following batch. Forge chips first shown by the opened chat, a send, a newly arrived message or an older page SHALL be resolved in one forge batch per render.

#### Scenario: Change event does not read the forge
- **WHEN** the chat shows a forge chip and a `change.started` event of the project is published
- **THEN** the related panel refreshes and the forge is not read

#### Scenario: New forge chip is resolved once
- **WHEN** the chat is open and an orchestrator message with two forge chips without copies arrives
- **THEN** both items are read from the forge in one read

### Requirement: Chat requests do not grow with content
Rendering the chat SHALL make the same number of remote requests and the same number of service calls whether the page holds 1 message or 30, with or without chips, widgets and forge chips: one `getMessages`, one `getRelated`, at most one reference resolution batch and at most one forge batch per render. Rendering MUST NOT read the forge. After the render, the items without a copy or with an old one SHALL be asked for in one refresh request per 100 items, each with one forge read. The chat MAY resolve its forge chips again after copies changed, without a forge read.

#### Scenario: One and thirty messages
- **WHEN** the chat renders a page with 1 message and again a page with 30 messages holding 40 chips of 4 kinds, 10 widgets and 5 forge chips, both with fresh copies of their forge items
- **THEN** both renders make the same number of remote requests and the same number of `listMessages`, `resolveMany` and forge read calls

#### Scenario: Items without copies cost one refresh
- **WHEN** the chat renders a page whose 5 forge chips name 5 items without copies
- **THEN** one refresh request with the 5 items is sent and the forge is read once
