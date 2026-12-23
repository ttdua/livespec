## MODIFIED Requirements

### Requirement: Chat list read
The service SHALL list a project's chat messages newest first, by page, from an optional cursor and a limit of 1 to 100 (default 50), and only the messages of one change's or Shaping's thread when a thread is given. Each entry SHALL hold the message with its references and widgets and, for a user message, its routing record with redirects and current routing (`undefined` when not routed). The result SHALL carry the next page's cursor, absent on the last page. A cursor that does not decode MUST be refused with `invalid-cursor`, a limit out of range with `invalid-page`.

#### Scenario: Two pages
- **WHEN** project `p1` holds 30 messages and is listed with limit 20, then with the returned cursor
- **THEN** the first page holds messages 30 down to 11 with a cursor, and the second holds 10 down to 1 without one

#### Scenario: Routing in the list equals the routing log
- **WHEN** a routed and redirected user message is listed
- **THEN** its entry's routing record equals the one the routing log returns for that message

#### Scenario: Bad cursor and limit
- **WHEN** the list is read with cursor `%%%`, and then with limit 0
- **THEN** the results are `invalid-cursor` and `invalid-page`

#### Scenario: Messages of one thread
- **WHEN** a project holds 3 messages in the thread of Shaping `sh-1`, 2 in another thread and 4 without a thread, and is listed with thread `sh-1` and limit 2, then with the returned cursor
- **THEN** the pages hold the newest 2 and then the oldest message of that thread, and no other message
