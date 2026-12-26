# Chat Paging Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** A project chat of any length keeps at most 5 pages loaded, always offers a way back to the newest message, and reads one thread through an index.

**Architecture:** `listMessages` reads pages on both sides of a position, so neighbouring pages always meet. The web app keeps a window of 1 to 5 page keys; pure functions in `domain/` decide the window and the control, hooks do the reading and scrolling. One migration indexes threads.

**Tech Stack:** TypeScript, Bun (`bun test`), Kysely on SQLite, Svelte 5.60.2, SvelteKit 3.6.0 remote functions, Valibot, e2e Army, go-task.

## Global Constraints

- Production code has no comments except JSDoc that describes the contract for callers.
- Components render only; hooks hold the logic; components never import `*.remote.ts`. Files under `domain/` have no rune and no I/O.
- A page holds 30 messages (`PAGE_SIZE`); at most 5 pages are loaded (`WINDOW_PAGES`).
- The list read runs at most four store queries.
- Control labels, exactly: `Jump to latest` and `New messages`.
- No new dependency, no new entry in `lint/exceptions.json`, no retries or raised timeouts.
- Tests live in `packages/orchestrator/tests/`, `tests/web/`, `tests/e2e/` and `tests/journeys/`, never under `src/`.
- The worktree has no `node_modules` yet: run `bun install --frozen-lockfile` first.
- Run `bunx @sveltejs/mcp svelte-autofixer <file> --async` on every changed `.svelte` and `.svelte.ts` file.
- Commit messages are English conventional commits. Never bypass the git hooks.

## Review Focus

- The chat holds fewer messages than fill the view, or none: no control, no load loop, and the first message is followed (Task 6, step 2, `Short chat shows no control`; existing `First message of an empty chat follows`).
- The user jumps to the latest while an older page is still loading: the late page is discarded (Task 6, step 2, `Jump during a load wins`).
- The user stays at the bottom of an anchored window while more than 30 messages arrive: the view keeps following (Task 6, step 2, `Follows past a full page`).
- A message arrives while a page is being loaded: it shows without a further event (Task 6, step 2, `Message arrives while the newest page loads`).
- A redirect is refused after the page holding the message was replaced: the stored routing shows again (Task 6, step 2, `Refused redirect after scrolling up`).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `PageDirection` (`packages/orchestrator/src/ports.ts`) | new | `"older" \| "newer"` | yes |
| `ChatPage` (same file) | modified | gains `previous?: string` | yes |
| `ChatStore.page` options (same file) | modified | `{ limit: number; thread?: ChatThread } & ({ beforeSeq?: number; fromSeq?: undefined } \| { fromSeq: number; beforeSeq?: undefined })`. `fromSeq` reads the oldest `limit` messages from that `seq` on. Both forms return newest first | yes |
| `OrchestratorService.listMessages` options | modified | gains `direction?: PageDirection` | yes |
| `orchestrator_chat_thread` | new | migration `202701080001_orchestrator_chat_thread`: index on `orchestrator_chat_messages (project_id, thread_kind, thread_id, seq) where thread_kind is not null` | no |
| `ChatPageView` (`chat/domain/views.ts`) | modified | gains `previous?: string` | no |
| `PagePosition` (same file) | new | `{ readonly cursor?: string; readonly direction?: "older" \| "newer" }` | no |
| `ChatService.messages` | modified | `(projectId: ProjectId, at?: PagePosition) => Async<ChatPageView, "invalid-cursor">` | no |
| `ChatService.newestId` | new | `(projectId: ProjectId) => Promise<string \| null>`; `null` for an empty chat | no |
| `messagesArgSchema` | modified | gains `direction: v.optional(v.picklist(["older", "newer"]))` | no |
| `getNewestId` (`chat.remote.ts`) | new | `query(projectIdSchema)` returning `string \| null` | no |
| `WINDOW_PAGES`, `NEWEST_PAGE` (`chat/domain/window.ts`) | new | `5`; `PagePosition` `{}` | no |
| `PageWindow` (same file) | new | `readonly PagePosition[]`, newest first, 1 to 5 | no |
| `isFollowing` (same file) | new | `(window: PageWindow) => boolean`; the window is only `NEWEST_PAGE` | no |
| `anchorOf` (same file) | new | `(newest: ChatPageView) => PagePosition`; `{ direction: "newer", cursor: newest.next }`, without `cursor` when `next` is absent | no |
| `olderThan`, `newerThan` (same file) | new | `(page: ChatPageView \| undefined) => PagePosition \| undefined`; from `next` with `older`, from `previous` with `newer` | no |
| `withOlder`, `withNewer` (same file) | new | `(window: PageWindow, at: PagePosition) => PageWindow`; adds at that end, drops at the other above 5 | no |
| `pageKey` (same file) | new | `(at: PagePosition) => string`; equal for equal positions | no |
| `missedPages` (same file) | new | `(named: readonly PagePosition[], wanted: readonly PagePosition[]) => readonly PagePosition[]`; wanted ones not named | no |
| `scrollControl` (`chat/domain/scroll.ts`) | new, replaces `showNewMessages` | `(bottom: boolean, newestId: string \| undefined, seenId: string \| undefined) => "latest" \| "new" \| undefined` | no |
| `followsArrival` (same file) | modified | `followedId: string \| null \| undefined`; `null` never follows | no |
| Chat memory (`chat-memory.svelte.ts`) | modified | `pageWindow(projectId): PageWindow` (default `[NEWEST_PAGE]`), `setPageWindow(projectId, window)`, `seenId(projectId)`, `rememberSeen(projectId, id \| undefined)`, `wasOpen(projectId)`, `markOpened(projectId)`, and the reactive `isReopening(projectId)` and `setReopening(projectId, value)`; `loadedCursors` and `rememberCursor` are removed | no |
| `WindowChange` (`use-page-loader.svelte.ts`) | new | `{ readonly keeps: (messageId: string) => boolean; readonly apply: () => void }` | no |
| `useChatPages` (same file) | modified | `(id: () => string, live: boolean) => ChatPages`; only a live one reopens and reads the newest id | no |
| `NewestId`, `useNewestId` (`use-newest-id.svelte.ts`) | new | `{ readonly current: string \| undefined; refresh(): Promise<void> }`; `(id: () => string, wanted: () => boolean) => NewestId` | no |
| `usePageEnds` (`use-page-ends.svelte.ts`) | new | `(list: () => HTMLElement \| undefined, top: () => HTMLElement \| undefined, bottom: () => HTMLElement \| undefined, pages: ChatPages, scroll: ChatScroll) => void` | no |
| `LoadedPages`, `useLoadedPages` (`use-loaded-pages.svelte.ts`); `PageLoader`, `usePageLoader` (`use-page-loader.svelte.ts`); `useReopening` (`use-reopening.svelte.ts`); `rowOf`, `messagesInView` (`chat/message-rows.ts`) | new | parts of `ChatPages` and `ChatScroll`; see Deviations | no |
| `ChatPages` (`use-chat-pages.svelte.ts`) | modified | see Task 5 | no |
| `ChatScroll` (`use-chat-scroll.svelte.ts`) | modified | see Task 5 | no |

### Deviations made during apply (all internal)

- The reading position is stored while scrolling, not on detach: the list has left the DOM when the hook detaches, which was the cause of the lost position. Leaving the bottom has already anchored the window, so detach only resets it at the bottom.
- `ChatPages` is split over `useLoadedPages`, `usePageLoader` and `useReopening`, one responsibility each, and the row lookups are in `message-rows.ts`.
- An outdated fetch is found with a change counter instead of a mark that is cleared.
- `usePageEnds` has one effect per end and starts loading 24 px (`BOTTOM_SLACK`) before the end is in view.
- `rememberSeen` accepts `undefined`, for an empty chat.
- After the merge of `orchestrator-context` (#261): `pagesHolding` is `pagesAbout` and `settleRedirect` is `settleRouting`, because a routing changes the pages of the message and of the questions about it. `settleRouting(messageId, named, isPosted)` has a third parameter: when a message arrived while the mutation ran, it also reads the newest page when that is loaded and not named, or the newest id when it is not loaded. `PAGES_LIMIT` is replaced by `WINDOW_PAGES`. The migration is numbered after the one of #261.
- `rereadChips` (`hooks/reread-chips.ts`) and `shownChips` (`domain/shown-chips.ts`) read the cached chips of a page again when it joins the window (design D10).
- `ChatPages` and `PageLoader` gain `readonly isNewerUnread: boolean`: the next newer page could not be read, so the control shows at the end of the loaded pages.
- A message counts as in view from 1 px on; with fractional row heights the remembered message could otherwise move up by one.

---

## Task 1: List read in both directions — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/orchestrator/src/ports.ts`
- Modify: `packages/orchestrator/src/store/chat-repository.ts`
- Modify: `packages/orchestrator/src/server/list.ts`
- Modify: `packages/orchestrator/src/server/orchestrator-service.ts`
- Modify: `packages/orchestrator/tests/testing/memory-repository.ts`
- Test: `packages/orchestrator/tests/testing/repository-contract.ts`
- Test: `packages/orchestrator/tests/server/list.test.ts`

**Interfaces:**
- Consumes: nothing from other tasks.
- Produces: `PageDirection`, `ChatPage.previous`, `ChatStore.page` with `fromSeq`, `listMessages` with `direction`.

- [ ] **Step 1: Write the failing contract test** `page from a position towards newer messages` in `repository-contract.ts`. With 5 messages in `P1` (2 and 4 in one thread, message 4 with a reference):

| Call | Expected `seq` |
|---|---|
| `page(P1, { fromSeq: 2, limit: 3 })` | `[4, 3, 2]`, and message 4 has its reference |
| `page(P1, { fromSeq: 1, limit: 10 })` | `[5, 4, 3, 2, 1]` |
| `page(P1, { fromSeq: 6, limit: 3 })` | `[]` |
| `page(P1, { fromSeq: 1, limit: 1, thread })` | `[2]` |
| `page(P1, { fromSeq: 3, limit: 2, thread })` | `[4]` |

- [ ] **Step 2: Implement `fromSeq` in both stores.** SQLite: `seq >= fromSeq`, order by `seq` ascending, limit, then reverse the rows. Run `bun test packages/orchestrator/tests/store packages/orchestrator/tests/testing`. Expected: PASS.

- [ ] **Step 3: Write the failing list tests** in `list.test.ts`, named after the scenarios:
  - `Pages on both sides of a cursor meet`, `Newer pages reach the newest message`, `Newer page fills up`, `Newer messages of one thread`: the numbers of the delta spec.
  - `The end where a read started repeats its cursor`: 70 messages, limit 30; the older read from cursor c has `previous === c`, the newer read from c has `next === c`; a newer read without a cursor has no `next`; an older read without a cursor has no `previous`.
  - `A newer page that ends exactly at the newest message has no previous cursor`: 60 messages, limit 30, second newer page.
  - Extend `Fixed number of queries`: `direction: "newer"` with limits 1 and 20, with and without a thread, runs at most 4 queries.

- [ ] **Step 4: Implement in `list.ts`.** A newer read without a cursor uses `fromSeq: 1`. It asks for `limit + 1` rows; the extra row is the newest one and is cut. `previous` is then `encodeCursor` of the cut row's `seq`, and absent when no row was cut. The end where the read started repeats the given cursor: `previous` of an older read, `next` of a newer one. Split the older and newer halves into their own functions so `listMessages` stays one flow.

- [ ] **Step 5: Verify and commit.** `bun test packages/orchestrator`. Expected: PASS. Commit `feat(orchestrator): list chat messages towards newer ones`.

---

## Task 2: Thread index — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Easy
**Blocked by:** Task 1

**Files:**
- Modify: `packages/orchestrator/src/store/migrations.ts`
- Test: `packages/orchestrator/tests/store/chat-repository.test.ts`
- Test: `packages/orchestrator/tests/store/migrations.test.ts`

**Interfaces:**
- Consumes: `ChatStore.page` with `fromSeq`.
- Produces: index `orchestrator_chat_thread`.

- [ ] **Step 1: Measure before.** A script outside the repository (not committed) opens a file store through `openStore` and `migrateToLatest`, writes 1 000, 10 000 and 100 000 messages with the thread's 20 messages first, and prints the median of 50 calls of `sqliteChatStore(db).page(p, { thread, limit: 31 })` and its query plan. Keep the output.

- [ ] **Step 2: Write the failing tests.** `Thread page uses the index` in `chat-repository.test.ts`, with the `planFor` pattern of `Paged reads use the partial indexes` moved to a helper both tests use. For `{ thread, limit: 5, beforeSeq: 9 }` and `{ thread, limit: 5, fromSeq: 1 }` the plan of the message read names `orchestrator_chat_thread` and has no `USE TEMP B-TREE`. In `migrations.test.ts`, add the index name to the list of expected indexes.

- [ ] **Step 3: Add the migration** `202701080001_orchestrator_chat_thread` as in Contracts. Check that `main` has no later or equal number. Run `bun test packages/orchestrator/tests/store`. Expected: PASS, including `Paged reads use the partial indexes`.

- [ ] **Step 4: Measure after** with the same script. Keep both outputs for the pull request text and for `apply.md`.

- [ ] **Step 5: Commit** `perf(orchestrator): index chat messages by thread`.

---

## Task 3: Chat server — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Modify: `apps/web/src/lib/features/chat/domain/views.ts`
- Modify: `apps/web/src/lib/features/chat/server/chat.service.ts`
- Modify: `apps/web/src/lib/features/chat/schemas/chat.schema.ts`
- Modify: `apps/web/src/lib/features/chat/remote/chat.remote.ts`
- Modify: `apps/web/src/lib/features/dev-fixture/server/chat-counters.ts`
- Test: `tests/web/chat/chat.service.test.ts`
- Test: `tests/web/chat/chat.schema.test.ts`

**Interfaces:**
- Consumes: `listMessages` with `direction` and `previous`.
- Produces: `PagePosition`, `ChatPageView.previous`, `ChatService.messages`, `ChatService.newestId`, `getMessages`, `getNewestId`, `sendMessage`.

- [ ] **Step 1: Write the failing tests.** In `chat.service.test.ts`:
  - `Newer messages from a position`: 70 messages; `messages(p)`, then `messages(p, { cursor: first.next })`, then `messages(p, { cursor: second.previous, direction: "newer" })`. The third has the same entries as the first, `next` equal to `first.next`, and no `previous`.
  - `newestId is the last posted message, and null for an empty chat`: one `listMessages` call with limit 1.
  - The existing `messages(p, page.next)` and `messages(p, "garbage")` calls move to `{ cursor }`.

  In `chat.schema.test.ts`: `messagesArgSchema` accepts both directions and none, and refuses `"sideways"`.

- [ ] **Step 2: Implement service, view and schema.** The counter's `messages` passes the position through. Run `bun test tests/web/chat tests/web/dev-fixture`. Expected: PASS.

- [ ] **Step 3: Change the remote file.** `getMessages` passes the defined ones of `cursor` and `direction` (spread them, as the service does; the types are exact). `getNewestId` checks the project like the other queries. `sendMessage` replaces its own refresh by `await requested(getMessages, NEWEST_LIMIT).refreshAll()` with `NEWEST_LIMIT = 1`. The composer already names `getMessages({ projectId })`, so the app keeps working.

- [ ] **Step 4: Verify and commit.** `task lint:types` and `bun test tests/web`. Expected: PASS. Commit `feat(web-ui): read chat pages on both sides of a position`.

---

## Task 4: Chat rules — implements 4

**Covers:** 4.1, 4.2
**Difficulty:** Normal
**Blocked by:** Task 3

**Files:**
- Create: `apps/web/src/lib/features/chat/domain/window.ts`
- Modify: `apps/web/src/lib/features/chat/domain/scroll.ts`
- Test: `tests/web/chat/window.test.ts` (new)
- Test: `tests/web/chat/chat-view.test.ts`

**Interfaces:**
- Consumes: `PagePosition`, `ChatPageView`, `ChatService.messages`.
- Produces: everything in `domain/window.ts`; `scrollControl`; `followsArrival` with `null`.

- [ ] **Step 1: Write the failing window tests.**
  - `Chat of 1 000 messages end to end` (`test.each` with 1 000, 60, 31, 30 and 1 messages): use `createChatService` on `setupOrchestrator`, as `chat.service.test.ts` does, and store the messages with `chat.insert`, not through the service. Start with `[NEWEST_PAGE]`, replace it by `anchorOf(page)`, go older until `olderThan` is `undefined`, then newer until `newerThan` is `undefined`. After every step the window has at most 5 pages, and the concatenated message numbers fall by exactly 1 from entry to entry. Every message was seen, and the last window holds the newest one.
  - `the anchored newest page holds the same messages`: 45 messages; `messages(p, anchorOf(first))` has the entries and `next` of `first`.
  - `withOlder` drops the newest page and `withNewer` the oldest one above 5, and nothing at 5 or fewer.
  - `missedPages`: a wanted position equal to a named one is left out; `{ direction: "newer" }` and `{}` differ.

- [ ] **Step 2: Implement `window.ts`.** Run `bun test tests/web/chat/window.test.ts`. Expected: PASS.

- [ ] **Step 3: Write the failing scroll tests** in `chat-view.test.ts`, replacing the `showNewMessages` assertions:

| `scrollControl(bottom, newestId, seenId)` | Result |
|---|---|
| `(true, "m2", "m1")` | `undefined` |
| `(false, "m2", "m1")` | `"new"` |
| `(false, "m1", "m1")` | `"latest"` |
| `(false, undefined, "m1")` | `"latest"` |

  And `followsArrival({ bottom: 600 }, { bottom: 600 }, "m2", null)` is `false`.

- [ ] **Step 4: Implement, keeping `showNewMessages` until Task 5 removes its last use.** Run `bun test tests/web/chat`. Expected: PASS. Commit `feat(web-ui): rules of the chat page window`.

---

## Task 5: Chat page — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4, 5.5, 5.6
**Difficulty:** Very Hard
**Blocked by:** Task 4

**Files:**
- Modify: `apps/web/src/lib/features/chat/hooks/chat-memory.svelte.ts`
- Modify: `apps/web/src/lib/features/chat/hooks/use-chat-pages.svelte.ts`
- Modify: `apps/web/src/lib/features/chat/hooks/use-chat-scroll.svelte.ts`
- Modify: `apps/web/src/lib/features/chat/hooks/use-chat.svelte.ts`
- Modify: `apps/web/src/lib/features/chat/hooks/use-composer.svelte.ts`
- Create: `apps/web/src/lib/features/chat/hooks/use-newest-id.svelte.ts`
- Create: `apps/web/src/lib/features/chat/hooks/use-page-ends.svelte.ts`
- Delete: `apps/web/src/lib/features/chat/hooks/use-older-pages.svelte.ts`
- Delete: `apps/web/src/lib/features/chat/domain/pages.ts`
- Modify: `apps/web/src/lib/features/chat/domain/scroll.ts`
- Modify: `apps/web/src/lib/features/chat/components/ChatMain.svelte`
- Modify: `apps/web/src/lib/features/chat/remote/chat.remote.ts`
- Create: `tests/e2e/support/chat-scroll.ts`
- Create: `tests/e2e/chat-paging.check.ts`
- Modify: `tests/e2e/chat-live.check.ts`
- Modify: `tests/repo/native-actions.json`
- Modify: `tests/web/chat/chat-view.test.ts`
- Modify: `.e2e/cache/` (recordings)

**Interfaces:**
- Consumes: Contracts of Tasks 3 and 4.
- Produces:

```ts
export interface ChatPages {
  readonly ready: boolean;
  /** Set only while no page was ever shown. */
  readonly error: string | undefined;
  readonly entries: readonly ChatEntryView[];
  readonly window: PageWindow;
  readonly hasOlder: boolean;
  readonly hasNewer: boolean;
  /** The newest message of the chat, loaded or not; `undefined` while unknown. */
  readonly newestId: string | undefined;
  /** Fetches the next page, then hands the window change to `swap`. A failure changes nothing. */
  load(direction: "older" | "newer", swap: (change: WindowChange) => Promise<void>): Promise<void>;
  /** Fixes the newest page to its position; does nothing when already anchored. */
  anchor(): void;
  /** Replaces the window by the newest page, read fresh; `false` when it could not be read. */
  toNewest(): Promise<boolean>;
  /** The page to name in a send; empty while the newest page is not loaded. */
  newestPages(): readonly PagePosition[];
  pagesHolding(messageId: string): readonly PagePosition[];
  queriesOf(pages: readonly PagePosition[]): readonly ReturnType<typeof getMessages>[];
  /** Never rejects. After a send: reads the newest page when it is loaded and not in `named`, or the newest id when it is not loaded. */
  settleSend(named: readonly PagePosition[]): Promise<void>;
  /** Never rejects. After a redirect: reads the loaded pages holding `messageId` that are not in `named`. */
  settleRedirect(messageId: string, named: readonly PagePosition[]): Promise<void>;
  /** A message was posted: reads the newest loaded page, or only the newest id. */
  refreshNewest(): Promise<void>;
  /** Refreshes every loaded page. */
  refreshAll(): Promise<void>;
}

export interface ChatScroll {
  readonly control: "latest" | "new" | undefined;
  attach(node: HTMLElement): () => void;
  restoreOnce(): void;
  /** Shows the newest message and keeps only the newest page. */
  jump(): Promise<void>;
  /** Applies a window change without moving the view; does nothing when a message in view would be dropped. */
  swap(change: WindowChange): Promise<void>;
}
```

- [ ] **Step 1: Reproduce the lost position through the UI.** Create `tests/e2e/support/chat-scroll.ts` with `scrollChatTo(screen, end: "top" | "bottom")`; move `scrollChatToTop` of `chat-live.check.ts` into it and move its entry in `native-actions.json` to the new file and line, reason kept. Write in `tests/e2e/chat-paging.check.ts`:
  - `Message arrives while the chat is closed`: 45 orchestrator messages (a user message makes the fixture post a notice); scroll to the top; `filler 1` attached; close with `agent.act("Press Escape to close the chat")`; `chatPost`; open with `agent.act("Click the Chat button")`. The message in view is the one from before and `New messages` shows; after scrolling to the bottom, all 46 messages are shown once and in order.
  - `Reopened without a new message`: 45 messages; load both pages, then scroll so that `filler 20` is the first message in view; close; open. Wait until requests are quiet (`settled`), then expect `filler 20` in view and no `New messages` button. A position at the very top proves nothing: a new list starts there. Step 8 adds the assertion that `Jump to latest` shows; the old code has no such button.

  Start from `/projects/<id>` so that closing leaves a page with the `Chat` button. Run `task e2e:technical:record -- tests/e2e/chat-paging.check.ts`. Expected: both FAIL because the message from before is not in view. The missing message is proven at function level only, and the wrong label was never reproduced; `apply.md` says so. If one passes, stop and report.

- [ ] **Step 2: Memory and pages.** Replace the cursors by the window in `chat-memory.svelte.ts` and implement `ChatPages`:
  - Keep the query proxies of the window in one `$derived` array; a proxy nobody holds loses its cache entry.
  - `entries` is the concatenation of the pages. `hasOlder` and `hasNewer` come from `olderThan(last page)` and `newerThan(first page)`.
  - `anchor()` calls `set()` on the anchored query with the newest page's current value, then changes the window. When the newest query is `loading`, it also calls `refresh()` on the anchored one.
  - `load()` anchors first when following, keeps the window it started from, fetches, and drops the result when the window is another one by then. One load at a time: a call for the opposite end meanwhile is remembered and runs when the current one is done; a call for the same end is ignored.
  - `refreshNewest`, `refreshAll`, `settleSend` and `settleRedirect` mark a running fetch of `load()` or `toNewest()` as outdated. After a fetch, while it is marked, clear the mark and fetch again; then swap.
  - `load()`, `toNewest()` and the newest id always fetch with `refresh()`, never by awaiting the query.
  - `use-newest-id.svelte.ts` holds the id read by `getNewestId`: read when `wanted()` turns true (live and `hasNewer`), read again by `refresh()`, `undefined` when not wanted. Only the live panel uses it, so the related panel sends no second request.

- [ ] **Step 3: Reopening.** `useChatPages` with `live` owns this, in an `$effect` whose teardown calls `markOpened` (not `onDestroy`, which also runs on the server). The effect tracks only the project id; everything else runs in `untrack`, or a later window change would reopen the chat again. When it starts and `wasOpen` holds, it:
  1. sets `isReopening`;
  2. calls `refresh()` on the window's queries that are `ready` or have an `error`, and waits for all window queries to settle;
  3. when one of them has no value, resets the window to `[NEWEST_PAGE]`, calls `refresh()` on that page and waits for it;
  4. clears `isReopening`.

  The teardown cancels a running reopen: it clears `isReopening`, and the rest of that run does nothing. While `isReopening` holds, `ready` is `false` and `error` is `undefined` for both panels. On detach, and only when the position was restored (`#restored`), `useChatScroll` resets the window to `[NEWEST_PAGE]` at the bottom and calls `pages.anchor()` otherwise.

- [ ] **Step 4: Both ends.** `usePageEnds(list, top, bottom, pages, scroll)` observes an element above and one below the list and calls `pages.load("older" | "newer", scroll.swap)`. Its effect reads `pages.window`, `hasOlder` and `hasNewer`, so observers are created again when one changes. `ChatMain.svelte` gets the lower element and, while `hasNewer`, the text `Loading newer messages…`.

- [ ] **Step 5: Scrolling.** `useChatScroll(projectId, pages, ready)`:
  - Bottom means `atBottom(node)` and not `hasNewer`. Leaving the bottom calls `pages.anchor()`, also when `#arrive` decides not to follow.
  - The seen id lives in the chat memory and is set at the bottom only.
  - An arrival is judged by the newest rendered message, only when `hasNewer` is false. While `hasNewer`, a measured scroll changes no state as long as the followed row still ends inside the viewport (within `BOTTOM_SLACK`); otherwise it sets `#followed` to `null` and `#bottom` to `false`. A restore into such a window sets it to `null` too.
  - `swap` returns without applying when `change.keeps` is false for any message in view. Otherwise it notes the first visible message and its top, applies, awaits `tick()`, and adds the difference of the tops to `scrollTop`. An arrival that follows during a swap calls `toBottom` only after this correction.
  - `jump` only scrolls when the window is following; otherwise it awaits `toNewest()` and `tick()`, then scrolls and measures. When `toNewest()` is `false`, nothing changes.

- [ ] **Step 6: Mutations.** `useComposer` gets the pages as a third argument and names `queriesOf(newestPages())` and `watchChat`. `redirect` names `pagesHolding(messageId)` with overrides. Both settle in `finally` with what they named: `settleSend` and `settleRedirect`. SvelteKit releases the overrides before the command settles. In `chat.remote.ts`, `PAGES_LIMIT` becomes 5 and its JSDoc says "the loaded window". In `use-chat.svelte.ts`, a changed `routing` calls `refreshAll()`, and `refreshNewest()` as well when `latest` changed and the newest page is not loaded.

- [ ] **Step 7: Control and cleanup.** The button shows while `scroll.control` is set, reads `New messages` for `"new"` and `Jump to latest` for `"latest"`, and calls `scroll.jump`. Delete `domain/pages.ts`, `use-older-pages.svelte.ts`, `showNewMessages` and the tests `paging` and `paging copies`.

- [ ] **Step 8: Verify.** Run the autofixer on the changed files, `task lint`, `bun test tests/web tests/repo`, then `task e2e:technical:record -- tests/e2e/chat-paging.check.ts` and the same for `chat-live`, `chat-remote` and `chat-request-count`. Expected: PASS, including both tests of step 1. Run `bun fmt --no-script .e2e/cache`. Add the `Jump to latest` assertion to `Reopened without a new message`. In `chat-live.check.ts`, the assertions that no `New messages` button exists stay as they are; add `Jump to latest` to `New messages control` before the message is posted. Commit `feat(web-ui): keep a bounded window of chat pages`.

---

## Task 6: Browser tests and recordings — implements 6

**Covers:** 6.1, 6.2, 6.3
**Difficulty:** Hard
**Blocked by:** Task 2, Task 5

**Files:**
- Modify: `tests/e2e/chat-paging.check.ts`
- Modify: `tests/e2e/chat-remote.check.ts`
- Modify: `tests/e2e/support/chat-scroll.ts`
- Modify: `tests/repo/native-actions.json`
- Create: `tests/journeys/chat-paging.journey.ts`
- Modify: `.e2e/cache/` (recordings)

**Interfaces:**
- Consumes: `scrollChatTo`, `chatPost`, `chatRoute`, `holdRoute`, `openQuietChat`, `remoteNames`.
- Produces: nothing for other tasks.

- [ ] **Step 1: Add `messageTop(screen, text)`** to `chat-scroll.ts`: the top of that message relative to the list, in pixels, read with `screen.evaluate` on a line of its own text, since one file cannot list the same line twice. Its `native-actions.json` entry has kind `not-an-action`, reason "Reads the position of a message; it operates no UI."

- [ ] **Step 2: Write the technical checks.** Messages are `filler <n>`; 200 is the most the fixture seeds. All messages are from the orchestrator unless said otherwise; a user message makes the fixture post a notice after it. "At the oldest" means scrolling to the top until `filler 1` is attached.

| Test | Steps | Assertion |
|---|---|---|
| `View stays while a page is dropped` | 200 messages; load 5 pages; hold `getMessages`; scroll to the top; when it is reached, read `messageTop` of the first message in view; release; wait until an older message is attached | `messageTop` changed less than 2 px; at most 150 messages |
| `Scroll away while a page loads` | as above, but scroll to the bottom before the release; after it, wait until requests are quiet | `filler 200` is in view and `filler 50` is not attached |
| `Message arrives while the newest page loads` | 45 messages; at the oldest, post one and wait for `New messages`; hold `getMessages`; scroll to the bottom; when it is reached, post another and wait until its `getNewestId` was answered; release | both posted messages are attached, in order |
| `Reopening reads each page once` | 45 messages; scroll to the top; close; open | 2 `getMessages` requests |
| `Routing change refreshes loaded pages only` | 200 messages, the last one from the user without routing; at the oldest; `chatRoute` it | at most 5 `getMessages`, at least 1 |
| `New message while reading history` | 200 messages; at the oldest; `chatPost` | `filler 1` in view; no `getMessages`; `New messages` shows |
| `Page cannot be read` | 45 messages; abort `getMessages` once; scroll top, bottom, top | 30 messages after the first try, 45 after the second |
| `Scroll up during a send` | 45 messages; hold `sendMessage`; send; scroll to the top until `filler 1` is attached; release | `filler 1` in view and `New messages` shows; after activating it the sent text is in view |
| `Refused redirect after scrolling up` | as `Refused redirect` in `chat-live.check.ts` with 45 messages, holding `redirectMessage` while an older page loads | the line shows `→ answered` and `change closed` |
| `Follows past a full page` | 31 messages; scroll up and back to the bottom; post 31 more | the last posted message is in view; no control |
| `Jump during a load wins` | 45 messages; hold `getMessages`; scroll to the top; activate the control; release; wait until requests are quiet | the newest message is in view; `filler 1` is not attached; at most 30 messages |
| `Short chat shows no control` | 2 messages | neither label shows; exactly one `getMessages` was sent on opening |

  In `chat-remote.check.ts`, extend `Unknown project is refused` with the same assertion for `getNewestId`.

- [ ] **Step 3: Write the journeys** in `chat-paging.journey.ts`, every action through `agent.act`: `Way back to the newest message / Jump to latest after reading history`, `Way back to the newest message / Jump while the newest page is not loaded`, `Bounded conversation pages / Dropped pages load again`, `Chat state is kept / Reopened without a new message`, `Sending a message / Send while the newest page is not loaded`. Steps and expectations are those of the delta scenarios. Scroll with the goal of the existing journey, `Scroll the conversation to its top`, once per page, and `Scroll the conversation to its bottom` on the way down. Assert that the sent text is in view, not that it is last.

- [ ] **Step 4: Record.** Needs `CHROME_HEADLESS_SHELL_PATH`, `E2E_MODEL_BASE_URL`, `E2E_MODEL_ID` and `E2E_MODEL_API_KEY`; stop and ask the owner when one is missing. Run `task e2e:technical:record -- tests/e2e/chat-paging.check.ts` and `task e2e:journeys:record -- --workers 1 tests/journeys/chat-paging.journey.ts`, then `bun fmt --no-script .e2e/cache`. The new button changes the page that `chat-open` and `chat-read` recorded: replay both strictly and record them again if they are stale. When a scroll step of a journey records but does not replay, stop and propose a `native-actions.json` entry with the evidence; do not add it alone.

- [ ] **Step 5: Verify and commit.** `task check`, then `task e2e`. Expected: PASS with no model call. Commit `test(web-ui): browser tests of chat paging`.

---

## Scenario → test

**ui-chat, new requirements**

- Chat of 1 000 messages end to end → `window.test.ts` (Task 4); the browser part with 200 messages in the journey `Dropped pages load again`
- Dropped pages load again → journey of that name
- View stays while a page is dropped, Scroll away while a page loads, Page cannot be read → `chat-paging.check.ts`
- Routing change refreshes loaded pages only, New message while reading history, Message arrives while the newest page loads → `chat-paging.check.ts`
- Jump to latest after reading history, Jump while the newest page is not loaded → journeys of those names
- No control at the bottom → `chat-paging.check.ts` `Short chat shows no control`, and the start of the journey `Jump to latest after reading history`

**ui-chat, changed requirements**

- Message arrives while the chat is closed → `chat-paging.check.ts`
- Reopened without a new message → `chat-paging.check.ts` and journey
- Draft survives closing, Scroll position survives closing → `chat-open.journey.ts` (existing)
- Older messages load on scroll → `chat-read.journey.ts` (existing)
- New message arrives live, New messages control, Message arrives right after the user scrolls up, View at the bottom follows, First message of an empty chat follows → `chat-live.check.ts` (existing)
- Send while the newest page is not loaded → journey of that name
- Send a message, Blank message is refused, Too long message is refused → `chat-compose.journey.ts` (existing)
- Newer messages from a position → `chat.service.test.ts` (Task 3)
- Unknown project is refused → `chat-remote.check.ts` (existing)
- Unknown question is refused, Pick refreshes in the same request → `chat-remote.check.ts` (from #261)
- Live stream yields versions only, Live stream stops on disconnect → `chat-live.check.ts` (existing)
- Send refreshes in the same request, Redirect refreshes in the same request → `chat-remote.check.ts` (existing)
- Scroll up during a send → `chat-paging.check.ts`
- One and thirty messages, Items without copies cost one refresh → `chat-request-count.check.ts` (existing)
- Change event does not read the forge, New forge chip is resolved once → `chat-live.check.ts` (existing)

**orchestrator**

- Thread page uses the index → `chat-repository.test.ts` (Task 2)
- Question in the list → `list.test.ts` (from #261)
- Two pages, Routing in the list equals the routing log, Bad cursor and limit, Messages of one thread → `list.test.ts` (existing)
- Pages on both sides of a cursor meet, Newer pages reach the newest message, Newer page fills up, Newer messages of one thread → `list.test.ts` (Task 1)
