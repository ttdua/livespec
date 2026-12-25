## 1. Orchestrator: list read in both directions

Blocked by: none

- [x] 1.1 Read a store page from a position towards newer messages, in the SQLite and in-memory stores ("Chat list read", design D1)
- [x] 1.2 Add `direction` and `previous` to `listMessages` within the query budget ("Chat list read")

## 2. Orchestrator: thread index

Blocked by: 1

- [x] 2.1 Measure a thread page on the real store before the index
- [x] 2.2 Add the index migration and prove both query plans ("Thread page cost", design D9)
- [x] 2.3 Measure again and keep both results for the pull request

## 3. Chat server: pages from a position and the newest id

Blocked by: 1

- [x] 3.1 Pass direction and `previous` through the chat service, view, schema and `getMessages` ("Chat remote functions")
- [x] 3.2 Add `getNewestId` ("Chat remote functions", design D6)
- [x] 3.3 Refresh in `sendMessage` only the page the client names ("Chat mutations declare their refreshes", design D7)

## 4. Chat rules: page window and control

Blocked by: 3

- [x] 4.1 Pure rules of the page window ("Bounded conversation pages", design D2)
- [x] 4.2 Pure rules of the control and of pages missed by a mutation ("Way back to the newest message", design D6, D7)

## 5. Chat page: window, scrolling and control

Blocked by: 4

- [ ] 5.1 Reproduce the missing message and the wrong label through the UI ("Chat state is kept")
- [ ] 5.2 Keep the window in the tab's memory and load, drop and refresh pages through it ("Bounded conversation pages", "View while pages load", "Live changes read loaded pages only", design D2, D3, D8)
- [ ] 5.3 Watch both ends of the conversation ("Bounded conversation pages", design D4)
- [ ] 5.4 Decide bottom, follow and control from the window ("Conversation", "Way back to the newest message", design D5, D6)
- [ ] 5.5 Name the loaded pages in a send and a redirect ("Chat mutations declare their refreshes", "Sending a message", design D7)
- [ ] 5.6 Remove `mergeEntries`, `nextCursor` and `use-older-pages`

## 6. Browser tests and recordings

Blocked by: 2, 5

- [ ] 6.1 Technical checks of paging, live changes, mutations and failures
- [ ] 6.2 Journeys of the user-facing scenarios
- [ ] 6.3 Record, replay strictly and run the full gate
