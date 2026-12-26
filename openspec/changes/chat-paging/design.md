## Context

The agreed behaviour is in `brainstorm.md`. This document covers how to build it.

- `getMessages` is a SvelteKit query. The conversation is a list of these queries, and both chat panels share their cache by argument.
- The newest page is read without a cursor, so its content slides when a message arrives. Older pages are read by a cursor and never change. `mergeEntries` hides the resulting gap with entries carried from earlier reads, but the carry is lost when the chat closes. This is the cause of the missing message.
- A message `seq` is dense per project, and messages are never changed or deleted.
- A cached query can outlive a closed chat, because its cache entry goes only when its proxies are garbage collected.

## Goals / Non-Goals

**Goals:**
- Adjacent pages meet at one position by construction, so no merging or carrying is needed.
- The rules for the loaded pages are pure functions that can be tested without a browser.
- No extra request when a chat opens.

**Non-Goals:**
- Virtual rendering, a different page size, and paging changes in the Shaping dialog.

## Decisions

### D1: A cursor is a position between two messages (`public`)

`listMessages` gains `direction?: "older" | "newer"`, `older` by default. A cursor for `seq` n is the position just before message n. An older read returns messages before it, a newer read messages from it on. The same cursor therefore gives two pages that meet exactly.

- `next` stays the position at the page's old end. The new `previous` is the position at its new end, absent when the read reached the newest message.
- The end where the read started repeats the given cursor. Both ends are known without another store query, so the budget of four queries holds.
- A newer read without a cursor starts at the oldest message.
- Entries stay newest first in both directions.

*Alternative:* a second cursor kind for newer reads. Rejected: two kinds have to be kept adjacent by the caller.

### D2: The loaded pages are a list of page keys

A chat window is a list of 1 to 5 keys, newest first. It has two forms:

| Form | Keys | When |
|---|---|---|
| Following | only the newest page, read without a cursor | on opening, after a jump, while the view stays at the bottom |
| Anchored | pages read from positions | once the view leaves the bottom or an older page loads |

- Anchoring replaces the newest page by a newer read from its `next`, or from the oldest message when it has none. That read holds the same messages, so the client fills its query with `set()` and sends nothing.
- When the newest page is being refreshed at that moment, the anchored page is read once, so the running refresh is not lost.
- An anchored newest page grows until it holds 30 messages. Then it no longer changes, and its `previous` leads to the next page. In a chat of 30 messages or more it is full from the start, so the first arrival after scrolling up already lies outside the loaded pages.
- Neighbours always share one position, so the conversation is the plain concatenation of the pages. `mergeEntries`, the carry and `nextCursor` are removed.

*Alternative:* pages aligned to multiples of 30. Rejected: the newest page could hold one message, so opening a chat would need two reads.

### D3: Fetch first, then swap

A page is fetched while the old window stays. Then the first visible message is measured, the window changes in one step (one page added, the far one dropped), and the scroll position is corrected by how far that message moved. Measuring after the fetch keeps scrolling done during the fetch. A follow to a new message that the same change triggers waits until the correction is done; otherwise the correction would undo it. A swap is discarded when the window changed meanwhile, or when a message in view is on the page to be dropped. One fetch runs at a time. A request for the opposite end is remembered and runs when the current one is done, because a discarded swap does not create the observers again; a jump replaces the window and so discards a running load.

A live change or a mutation that settles while a page is being fetched marks that fetch as outdated, and the page is read once more before the swap. A change during that second read refreshes the page after the swap, so a busy chat cannot hold a page back. Without this, a message posted between the read and the swap would stay hidden, because the fetched page is not part of the window yet. A jump follows the same rule.

A fetched page can still be cached from an earlier visit, with an old routing or end. Every fetch therefore calls `refresh()`, which costs one request in all cases.

A query that failed keeps its rejection in the cache, so a retry has to call `refresh()`; awaiting it again would fail without a request. The error text replaces the conversation only when no page was ever shown.

### D4: Observers at both ends

One hook watches an element above and one below the messages, and replaces `use-older-pages`. The observers are created again whenever the window changes or an end gains or loses a further page, because an observer reports only changes: an end still in view would otherwise load nothing more.

### D5: "At the bottom" means the newest message is loaded

The end of the loaded pages counts as the bottom only when there is no newer page. When the anchored newest page overflows while the user is at the bottom, the lower observer loads the next page and the existing follow rule scrolls to it. The control does not show in between, because the stored state changes only on a scroll or an arrival.

The follow rule looks only at rendered messages, and only when no newer page exists. While newer pages exist, a measured scroll changes nothing as long as the followed message still ends in view: such an event can be the late echo of an earlier follow. Once it does not, the followed message is cleared, as it is on a restore into such a window, so loading pages by scrolling down never pulls the view.

### D6: The control compares message ids

The last seen newest message is kept per project next to the scroll anchor. The control compares it with the newest message of the chat:

- Newest page loaded: the id comes from that page.
- Newest page not loaded: the id comes from the new query `getNewestId`, read once on reaching this state and refreshed on each arrival. It reuses `listMessages` with limit 1.

*Alternative:* compare the live counters. Rejected: they start at zero when the server restarts, which would show `New messages` for nothing.

### D7: A mutation names the pages it refreshes

- A send names the newest loaded page, or no page when the newest one is not loaded. The server refreshes what was named, as `redirectMessage` does.
- The window can change while a mutation runs. When it settles, successfully or not, the pages that should have been named but were not, or whose refresh failed, are read once. This also removes an optimistic routing that anchoring copied from a redirect that was then refused.
- What a send reads afterwards is decided when it settles: the newest page when it is loaded and was not named, or `getNewestId` when it is not loaded.
- A redirect and a pick of a question's choice name every loaded page that holds the message or a question about it. The remote refreshes at most `WINDOW_PAGES` of them.

### D8: Reopening reads cached pages again

When the live panel mounts for a chat that was open before in this tab, it refreshes every page that is already in the cache, with a value or an error. The conversation is shown and its position restored only after that, so a chat closed at the bottom opens at its newest message however many arrived. When a page of the remembered window cannot be read, the chat opens with the newest page only. When that one cannot be read either, a copy read earlier stays shown while the browser still holds it, else the error text shows. Pages that are not cached are read anyway, so no page is read twice. The cached related read and the cached chips of these pages are refreshed too, because no live change reached them while the chat was closed. The first opening refreshes nothing, because its pages may come from the server-rendered response. Closing at the bottom forgets the window, so the next opening is a plain one.

### D10: A page that loads again reads its chips again

Live changes refresh only the chips of the loaded messages, and a chip's cached value can outlive the page that showed it. When a page joins the window, the chips and forge copies it shows that are already cached are therefore read again, in one batch each and without a forge read.

### D9: Partial index for threads

`orchestrator_chat_thread` covers `(project_id, thread_kind, thread_id, seq)` where `thread_kind is not null`. Messages without a thread cost no index space. On a simulated table both thread reads use it, and the plans of the pending and thread reply reads do not change; the existing plan test guards the latter.

## Risks / Trade-offs

- [The browser's own scroll anchoring adds to the correction] → Setting `scrollTop` clears the browser's anchor, which the current code already relies on. A technical check compares the position of the message before and after a swap.
- [A message arrives after a scroll the app has not handled, while the newest page is still read without a cursor] → The top message of that page can leave. It returns with the next older page, and the view decision itself still reads the real position.
- [Every 30th message at the bottom of an anchored window costs one more read] → Accepted; a chat that was never scrolled up has no such read.
- [Reopening waits for one round of reads instead of showing cached messages at once] → Accepted; the position is restored once, on current messages.
- [Loading a page fails] → The conversation stays. Scrolling away from the end and back tries again. When the page that failed holds a message that arrived at the bottom, the control shows.
- [Another branch adds a migration with the same number] → The number is checked against `main` before merging.

## Migration Plan

One migration adds the index; no row changes. Rolling back the application is not possible by installing the older version alone: at start the migrator refuses a database that holds a migration the application does not know. A rollback build must keep the migration `202701080001_orchestrator_chat_thread`, or the index and its row in the migration table are removed by hand first. This holds for every migration of the app store.

## Open Questions

None.
