## ADDED Requirements

### Requirement: Thread page cost
Listing the messages of one thread MUST find them through an index over project, thread and sequence, in both directions, so that its cost does not grow with the project's other messages.

#### Scenario: Thread page uses the index
- **WHEN** the store plans the page of one thread, towards older and towards newer messages
- **THEN** both query plans search the thread index and sort nothing

## MODIFIED Requirements

### Requirement: Chat list read
The service SHALL list a project's chat messages newest first, by page, from an optional cursor, a direction (`older` by default, or `newer`) and a limit of 1 to 100 (default 50), and only the messages of one change's or Shaping's thread when a thread is given. Each entry SHALL hold the message with its references and widgets and, for a user message, its routing record with redirects and current routing (`undefined` when not routed) and whether its question is open. The entry of a question SHALL hold the id of the message it asks about, its choices, whether it is open and, when it was settled by a target among its choices, which one. A cursor returned by the same list names the position just before one message: an `older` read SHALL return the newest messages before that position, a `newer` read the oldest messages from it on, that message included, and both SHALL list them newest first. A read without a cursor SHALL start at the newest message, or at the oldest one for `newer`. The result SHALL carry `next`, the cursor at its old end, absent when no older message exists, and `previous`, the cursor at its new end, absent when the read reached the newest message. A cursor that does not decode MUST be refused with `invalid-cursor`, a limit out of range with `invalid-page`.

#### Scenario: Two pages
- **WHEN** project `p1` holds 30 messages and is listed with limit 20, then with the returned cursor
- **THEN** the first page holds messages 30 down to 11 with a `next` cursor, and the second holds 10 down to 1 without one

#### Scenario: Routing in the list equals the routing log
- **WHEN** a routed and redirected user message is listed
- **THEN** its entry's routing record equals the one the routing log returns for that message

#### Scenario: Bad cursor and limit
- **WHEN** the list is read with cursor `%%%`, and then with limit 0
- **THEN** the results are `invalid-cursor` and `invalid-page`

#### Scenario: Messages of one thread
- **WHEN** a project holds 3 messages in the thread of Shaping `sh-1`, 2 in another thread and 4 without a thread, and is listed with thread `sh-1` and limit 2, then with the returned cursor
- **THEN** the pages hold the newest 2 and then the oldest message of that thread, and no other message

#### Scenario: Pages on both sides of a cursor meet
- **WHEN** a project holds 70 messages and is listed with limit 30, and then with the returned `next` cursor in both directions
- **THEN** the `older` page holds messages 40 down to 11, and the `newer` page holds messages 70 down to 41 without a `previous` cursor

#### Scenario: Newer pages reach the newest message
- **WHEN** a project holds 70 messages and is listed with direction `newer` and limit 30 without a cursor, and then with each returned `previous` cursor
- **THEN** the pages hold messages 30 down to 1, 60 down to 31 and 70 down to 61, and only the last has no `previous` cursor

#### Scenario: Newer page fills up
- **WHEN** a `newer` page holds the 10 newest messages of a project, 5 messages are posted, and the page is listed again with the same cursor and limit 30
- **THEN** it holds the same 10 messages and the 5 new ones

#### Scenario: Newer messages of one thread
- **WHEN** a thread's 3 messages lie between other messages and the thread is listed with direction `newer` and limit 2, and then with the returned `previous` cursor
- **THEN** the pages hold the oldest 2 and then the newest message of that thread, and no other message

#### Scenario: Question in the list
- **WHEN** a question about `msg-1` with 3 choices is listed, and listed again after the second choice was picked
- **THEN** the question is first open and `msg-1` waits for a choice, and then it is settled with the second choice and `msg-1` waits for none
