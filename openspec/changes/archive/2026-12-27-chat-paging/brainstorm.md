## Design Summary

**Intent.** The project chat stays fast however long the conversation gets, in the page and in the store. The user can always get back to the newest message. Source: issue #262, which includes #350.

**Today.** The chat loads 30 messages per page and adds older pages on scrolling up. Loaded pages are never dropped, and every routing change refreshes all of them. The only control back to the newest message, `New messages`, shows after a message arrives. Reading one thread searches the project's whole chat.

**What the user gets**

- **Bounded history.** The chat keeps at most 5 adjacent pages (150 messages) loaded. Scrolling past the limit in either direction loads the next page and drops the page at the far end. The message being read does not move. Dropped pages load again on scrolling back.
- **A way back.** A control shows whenever the view is not at the newest message. It reads `Jump to latest`, or `New messages` once a message newer than the last one seen has arrived. Activating it brings the newest message into view and keeps only the newest page.
- **No interruption while reading.** When the newest page is not loaded, a new message changes only the label. This includes a message the user just sent.
- **Refreshes stay small.** A routing change refreshes only the loaded pages, so at most 5.
- **Reopening is exact.** Closing and opening the chat in the same tab returns to the same message with no message missing in between, and the label is right.
- **Fast threads.** Reading a thread page uses an index and does not search the rest of the chat.

**Defects of reopening the chat that this change fixes** (revised during apply, after trying to reproduce them through the UI)

- **Lost position.** Confirmed through the UI: after scrolling to an old message, closing the chat, a new message and opening it again, the chat did not return to that message in 4 of 4 runs. The existing requirement already asks for it.
- **Missing messages.** If older pages were loaded, the chat was closed, and a message arrived before it was opened again, a message between the pages is missing. Reproduced in the page-merging function only: of 46 messages, message 16 was lost. The UI test stopped earlier, at the lost position.
- **Wrong label.** Not reproduced. Reading the code suggested that reopening at a scrolled-up position shows `New messages` although nothing arrived; no run showed it. The right label stays a requirement of the new control.

**Existing requirements involved**

| Requirement | Effect |
|---|---|
| `ui-chat` › Conversation | Changed: page limit, loading in both directions, `Jump to latest` |
| `ui-chat` › Chat state is kept | Changed: no missing messages and a correct label on reopening |
| `ui-chat` › Sending a message | Changed: a sent message appears at the bottom at once only when the newest page is loaded; otherwise the control reads `New messages` |
| `ui-chat` › Chat remote functions | Changed: messages can also be read from a position towards newer ones |
| `ui-chat` › Chat mutations declare their refreshes | Affected: what a send refreshes when the newest page is not loaded must be stated |
| `ui-chat` › Related panel | Unchanged text: `In this conversation` lists items of the loaded messages, so its content now changes while scrolling |
| `orchestrator` › Chat list read | Changed: pages can be read towards newer messages |
| `orchestrator` › Chat list query budget | Unchanged: at most four store queries |

**Non-goals**

- Listing the referenced items of the whole chat in `In this conversation`; that needs its own read.
- Searching the chat or jumping to a date.
- Limiting the pages of the thread view in the Shaping dialog.
- Changing the page size of 30.

**Success**

- After scrolling up past three pages, `Jump to latest` shows and brings the newest message into view.
- With 1 000 messages scrolled end to end, at most 5 pages are loaded at once and a routing change refreshes at most 5.
- Reopening the chat restores the same message.
- The query plan of a thread page uses the index, and the pull request holds measurements from before and after.

## Alternatives Considered

### Alternative A: Sliding window readable in both directions
- **Approach**: Keep up to 5 adjacent pages. The message list can be read towards older and towards newer messages from any position.
- **Pros**: Pages always join without a gap, however many messages arrived; fixes the missing-message defect at its cause; the limit covers the DOM, the loaded data and the refreshes.
- **Cons**: The public list read of `@livespec/orchestrator` gains an additive option.

### Alternative B: Sliding window with remembered positions
- **Approach**: Keep the older-only list read. The page remembers the positions it passed on the way up and uses them to come back down.
- **Pros**: No API change.
- **Cons**: Remembered positions go stale when messages arrive; the page must then walk back from the newest page to fill the gap.
- **Why not chosen**: It keeps the cause of the missing-message defect and moves the gap handling into the page.

### Alternative C: Render only what is in view
- **Approach**: Keep every loaded page in memory and render only the visible messages.
- **Pros**: The smallest DOM; no reloading on scrolling back.
- **Cons**: Loaded data and refreshes still grow; messages vary in height, which makes keeping the position harder.
- **Why not chosen**: It fails the acceptance criterion that a routing change refreshes a bounded number of pages.

## Agreed Approach

Alternative A, chosen by the owner on 2026-12-26. It is the only one of the three that bounds the DOM, the data and the refreshes and also removes the cause of the missing messages. Its cost is one additive option in a public API.

## Key Decisions

- The limit is 5 pages of 30 messages.
- Jumping to the latest keeps only the newest page.
- While the newest page is not loaded, the view stays where it is, also after the user sends a message.
- `In this conversation` keeps following the loaded messages.
- The owner approved the additive option in the list read and one migration that only adds an index over project, thread and sequence.
- The index is justified by a measurement on a simulated SQLite table, with the thread at the start of the chat (the slow case). The pull request repeats it on the real store.

| Messages in the project | Thread page before | After |
|---|---|---|
| 1 000 | 0.2 ms | 0.01 ms |
| 10 000 | 4.7 ms | 0.02 ms |
| 100 000 | 66 ms | 0.01 ms |

## Open Questions

None.
