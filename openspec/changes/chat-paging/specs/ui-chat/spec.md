## ADDED Requirements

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

## MODIFIED Requirements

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

### Requirement: Chat requests do not grow with content
Rendering the chat SHALL make the same number of remote requests and the same number of service calls whether the page holds 1 message or 30, with or without chips, widgets and forge chips: one `getMessages` per loaded page (one page for a chat opened at its newest message, at most 5 for a chat opened again at a remembered position), at most one `getNewestId`, one `getRelated`, at most one reference resolution batch and at most one forge batch per render. Rendering MUST NOT read the forge. After the render, the items without a copy or with an old one SHALL be asked for in one refresh request per 100 items, each with one forge read. The chat MAY resolve its forge chips again after copies changed, without a forge read.

#### Scenario: One and thirty messages
- **WHEN** the chat renders a page with 1 message and again a page with 30 messages holding 40 chips of 4 kinds, 10 widgets and 5 forge chips, both with fresh copies of their forge items
- **THEN** both renders make the same number of remote requests and the same number of `listMessages`, `resolveMany` and forge read calls

#### Scenario: Items without copies cost one refresh
- **WHEN** the chat renders a page whose 5 forge chips name 5 items without copies
- **THEN** one refresh request with the 5 items is sent and the forge is read once

### Requirement: Forge chips are not refreshed by livespec events
Livespec events that refresh widgets and the related panel MUST NOT refresh forge chips already resolved and MUST NOT read the forge. The event `forge-item.changed` SHALL refresh the forge chips of the loaded messages and MUST NOT refresh the related panel or livespec chips; several such events SHALL lead to at most one running and one following batch. Forge chips first shown by the opened chat, a send, a newly arrived message or another loaded page SHALL be resolved in one forge batch per render.

#### Scenario: Change event does not read the forge
- **WHEN** the chat shows a forge chip and a `change.started` event of the project is published
- **THEN** the related panel refreshes and the forge is not read

#### Scenario: New forge chip is resolved once
- **WHEN** the chat is open and an orchestrator message with two forge chips without copies arrives
- **THEN** both items are read from the forge in one read
