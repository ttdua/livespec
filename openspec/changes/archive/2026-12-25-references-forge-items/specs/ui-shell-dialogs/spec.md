## ADDED Requirements

### Requirement: Forge chips are refreshed while shown
While a page shows forge chips or cards and is visible, it SHALL ask the server to refresh their items: at once for the items without a copy or with an old one, and then all shown items one minute after the last answer, or one minute after the chips were first shown when nothing had to be asked. The request SHALL be the `command` `refreshForgeItems`, one per project and 100 items, sent one after another, whose response carries the refreshed chips.

#### Scenario: Chip without a copy fills in
- **WHEN** a dialog shows the chip of issue 7 with stored label `#7 Old bug`, which has no copy, and issue 7 is closed on the forge
- **THEN** the chip first shows `#7 Old bug` without a state, and then `closed` without a reload

#### Scenario: Visible page refreshes every minute
- **WHEN** a page shows chips of 3 items and stays visible for one minute after the last answer
- **THEN** one refresh request with the 3 items is sent

#### Scenario: Only fresh copies are shown
- **WHEN** a page shows chips of 3 items whose copies are all fresh and stays visible for one minute
- **THEN** no refresh is sent at first, and one with the 3 items is sent after the minute

### Requirement: Forge item refresh command
`refreshForgeItems` SHALL take a project, 1 to 100 items (kind and a number of at most 9 digits) and whether the read is forced. It SHALL load the items in mode `if-old`, or `now` when forced, waiting at most 2 seconds for the forge, and SHALL refresh in its response the `resolveForgeItem` queries the client names. It names no live query to reconnect: an open chat learns of a changed copy through `forge-item.changed`.

#### Scenario: Refresh carries the chips
- **WHEN** a page without the chat refreshes 3 shown items without copies
- **THEN** the response carries their 3 resolved chips and no separate `resolveForgeItem` request is needed for them

#### Scenario: Slow forge does not hold the page
- **WHEN** a refresh of issue 12 without a copy is sent and the forge does not answer
- **THEN** the command answers after 2 seconds and the chip keeps its stored label

### Requirement: Refused forge item refresh
`refreshForgeItems` MUST fail with 404 for an unknown project and with 400 for invalid arguments, reading nothing.

#### Scenario: Unknown project of a refresh
- **WHEN** `refreshForgeItems` is called with a project id that does not exist
- **THEN** the call fails with status 404 and the forge is not read

#### Scenario: Too many items
- **WHEN** `refreshForgeItems` is called with 101 items
- **THEN** the call fails with status 400 and the forge is not read

### Requirement: Limits of the forge chip refresh
A hidden page MUST NOT ask for a refresh; when it becomes visible again it SHALL ask at once for the shown items that are due and were not asked for, and for those last asked for more than a minute ago. The page MUST NOT ask for the same item more than once a minute, except for a forced read. A failed refresh MUST leave the chips as they are.

#### Scenario: Hidden page asks nothing
- **WHEN** a page with forge chips is hidden for 10 minutes and then shown again
- **THEN** no refresh is sent while it is hidden, and one is sent when it is shown

#### Scenario: Page opened in the background
- **WHEN** a hidden page resolves the chip of an item without a copy and is shown 10 seconds later
- **THEN** the item is asked for when the page is shown

#### Scenario: Failing forge is not asked in a loop
- **WHEN** the forge cannot be read and a chip without a copy stays shown
- **THEN** its item is asked for at most once a minute

### Requirement: Forge item read again after its page was opened
After a forge chip's or card's link was opened, the page SHALL ask for a forced read of that item when the user comes back to it, whatever the age of the copy, when the item is still shown.

#### Scenario: Return from the forge page
- **WHEN** the link of issue 12, whose copy is fresh, was opened, the issue was closed there, and the page gets the focus again
- **THEN** the chip shows `closed` without a reload

#### Scenario: Return without having opened a link
- **WHEN** the page gets the focus again within a minute of the last refresh and no forge link was opened
- **THEN** no refresh is sent

## MODIFIED Requirements

### Requirement: Forge reference chips
A forge reference chip SHALL show `#<number>`, `issue` or `PR`, and the title and state (`open`, `closed` or `merged`) of the item's stored copy, however old the copy is. Without a copy it SHALL show its stored label and no state; when the forge has no such item it SHALL show its stored label and `not found`. Showing a chip MUST NOT wait for the forge. Its link SHALL be built from the project's repository and the number, never from message text, and SHALL open with `rel="noopener noreferrer"`. When the forge cannot be read, the chip SHALL keep what it shows and its link. A reference that names no forge item (its id is not a number of at most 9 digits) SHALL give a chip without a link.

#### Scenario: Open pull request chip
- **WHEN** a dialog shows the chip of pull request 30, which is open with title `Add Retry-After header`
- **THEN** the chip shows `#30`, `PR`, `Add Retry-After header` and `open`

#### Scenario: Closed issue chip
- **WHEN** a dialog shows the chip of issue 7 with stored label `#7 Old bug`, and the copy of issue 7 is titled `Old crash` and closed
- **THEN** the chip shows `#7`, `Old crash` and `closed`

#### Scenario: Forge unreachable
- **WHEN** the project's forge cannot be read and a dialog shows the chip of issue 12, which has no copy
- **THEN** the chip shows its stored label and links to issue 12 of the project's repository

#### Scenario: Merged pull request chip
- **WHEN** a dialog shows the chip of pull request 12, whose copy is merged
- **THEN** the chip shows `merged`

#### Scenario: Unknown forge item
- **WHEN** a dialog shows the chip of issue 999 with stored label `#999 Ghost` and the forge answered that it has no such item
- **THEN** the chip shows `Ghost` and `not found`, and keeps its link

### Requirement: References resolve in one batch
The chips of one dialog render SHALL be resolved through the shared reference functions `resolveRef` and `resolveForgeItem` of `features/references/remote/` (`query.batch`), in at most one reference batch with one `resolveMany` call and one forge batch with one read of the stored copies per project, whatever their number. Resolving MUST NOT read the forge or write.

#### Scenario: Chips resolve in one batch
- **WHEN** a dialog text holds 1 chip, and another holds 25 chips of 3 kinds
- **THEN** each render makes one reference resolution request with one `resolveMany` call

#### Scenario: Resolving reads no forge
- **WHEN** a dialog text with chips of 5 issues is rendered on the server
- **THEN** the forge is not read

### Requirement: Remote arguments and mutations follow the platform rules
Every argument of a shell or dialog remote function SHALL have a Valibot schema, and a schema used by more than one remote function MUST live in the feature's `schemas/` folder. A mutation MUST declare what it changed with `set`, `refresh` or `requested`, and one that changes data behind a live query MUST reconnect it, except `refreshForgeItems`, whose changes reach open live queries through the event of the changed copy.

#### Scenario: Shared project id schema
- **WHEN** `waitingForYou` or `getProject` receives a project id argument
- **THEN** both validate it with the same schema from `features/shell/schemas/`

### Requirement: Live data over SSE
Live data in the UI SHALL arrive through SvelteKit `query.live` streams pushed by server events, without polling. The one exception is the refresh of shown forge items (Forge chips are refreshed while shown), because the forge does not tell the application about changes. A `form` or `command` that changes data shown by a live query SHALL reconnect the affected live queries with `.reconnect()` (through `requested`). A live stream SHALL stop listening for events when the client disconnects.

#### Scenario: Update arrives without polling
- **WHEN** a dialog is open and its item changes on the server
- **THEN** the dialog learns of it through its open live stream, and no request is made to the server between the change and the update other than that stream

#### Scenario: Mutation reconnects live queries
- **WHEN** the client calls a `command` with `.updates()` naming a live query whose data the command changes, and the command calls `requested(...).reconnectAll()` for that live query
- **THEN** the live query reconnects and the client shows the new value without a page reload

#### Scenario: Disconnect releases the subscription
- **WHEN** a live stream's client disconnects
- **THEN** the stream's event subscription is removed
