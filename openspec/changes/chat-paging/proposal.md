## Why

The project chat slows down as it grows. Every older page the user loads stays in the page, so after 20 pages 600 messages are rendered and each routing change reads all 20 pages again. After scrolling up there is no way back to the newest message until another one arrives. Reading one thread searches the project's whole chat: 66 ms in a simulated chat of 100 000 messages. Two defects belong to the same code: a message can be missing after the chat is closed and opened again, and the `New messages` control can show when nothing arrived. Bounding the loaded pages would make the missing message more frequent, so both are fixed here.

## What Changes

**Loaded pages of the conversation**
- From: older pages are added on scrolling up and never dropped.
- To: at most 5 adjacent pages of 30 messages are loaded; scrolling past either end loads the next page and drops the page at the far end.
- Reason: a bounded page, bounded memory and bounded refreshes.
- Impact: non-breaking; `In this conversation` lists the items of the loaded messages, as specified today, so its content now changes while scrolling.

**Way back to the newest message**
- From: `New messages` shows only after a message arrived while the user was scrolled up.
- To: a control shows whenever the view is not at the newest message. It reads `Jump to latest`, or `New messages` after a newer message arrived.
- Reason: the user can return at any time.
- Impact: non-breaking.

**Sent message while reading history**
- From: a sent message always appears at the bottom at once.
- To: it appears at once when the view is at the bottom; otherwise the view stays and the control reads `New messages`.
- Reason: sending does not take the user away from what they read.
- Impact: visible change of behaviour, approved by the owner.

**Reopening the chat**
- From: a message can be missing between pages, and the control can show without a new message.
- To: the same message is in view, no message is missing, and the control is right.
- Reason: defect fixes.
- Impact: non-breaking.

**Chat list read of `@livespec/orchestrator`**
- From: pages are read towards older messages only.
- To: pages can also be read towards newer messages.
- Reason: dropped pages can be loaded again without a gap.
- Impact: additive option and result field.

**Thread page**
- From: the filter runs over the project's messages.
- To: it uses an index over project, thread and sequence, added by one migration.
- Reason: the cost of a thread page no longer grows with the rest of the chat.
- Impact: non-breaking; no stored row changes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ui-chat`: `Conversation`, `Chat state is kept`, `Sending a message`, `Chat remote functions`, `Chat mutations declare their refreshes`, `Chat requests do not grow with content` and `Forge chips are not refreshed by livespec events` change; `Bounded conversation pages`, `View while pages load`, `Live changes read loaded pages only` and `Way back to the newest message` are added.
- `orchestrator`: `Chat list read` changes; `Thread page cost` is added.

## Impact

- `packages/orchestrator`: list read, chat store port with its SQLite and in-memory versions, one migration.
- `apps/web/src/lib/features/chat`: paging and scrolling hooks, their pure rules, `getMessages`, one new query for the id of the newest message, the send mutation.
- `apps/web/src/lib/features/dev-fixture`: the counter that wraps the chat service.
- Tests: unit tests, a new technical check file, five journeys, recorded cache.
- No new dependency. No breaking API change.
