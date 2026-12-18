## Context

The user-facing behaviour is settled in `brainstorm.md`. Building blocks on `main`:

- `OrchestratorService` (`packages/orchestrator/src/server/orchestrator-service.ts`): `postUserMessage`, `listMessages` (newest first, routing record per entry, at most four queries), `handBack`, `routeFallback`. Routing changes go through `forward` (`server/forward.ts`) and `RoutingLog.redirect`; `route_message` refuses a routed message unless it is handed back.
- `ReferenceSearch` (`packages/references/src/server/reference-search.ts`): `search`, `resolveMany` (one query per kind), `resolveTexts`. Chips are `@[label](ref:<kind>/<id>@<v>)` (`domain/chips.ts`). The projector is attached with the `request` and `unit` sources (`apps/web/src/lib/server/composition/wire.ts:312`).
- Dialogs (`apps/web/src/lib/features/dialogs`): `DialogKind { kind, groups, Main }`, `DialogItemSource { load, watch }`, `getItem`/`watchItems`, stack in the URL (`domain/stack.ts`), drafts (`useDialogDraft`), shortcuts (`lib/shared/hooks/use-shortcuts.svelte.ts`).
- `ProjectForge.forProject` (`packages/mcp/src/ports.ts`) gives the project's `ForgePort` and `RepoRef`.
- Board (`features/board`) shows the remote-function pattern used here: a `query` read with a version, one `query.live` yielding the version, `command` with `withOverride` and `requested(...).reconnectAll()`.

## Goals / Non-Goals

**Goals:**
- Chat dialog with a fixed number of remote requests and service calls per screen, whatever the number of messages, chips and widgets.
- One reference chip used by every dialog.
- User redirect with the same forwarding and idempotency guarantees as the orchestrator's own routing.

**Non-Goals:**
- Indexing forge items, Shapings or durable docs (#231, #232, #233).
- Unit progress, PR checks, Worker, Scout report and Spec diff cards (#234).
- Withdrawing an Input already enqueued to a change.
- The change and Shaping pages (`ui-timelines` #56) and the Worker widget's stop action.
- Message editing or deletion (messages are immutable).

## Decisions

### D1. Chat is a dialog kind whose item source is the project

`chat:<projectId>` is registered like the spec kinds. Its `DialogItemSource.load` returns an `ItemView` with title `Chat`, a version equal to the chat's live version, and an empty `related`, so the frame's banner and title logic work unchanged. The main panel does not render from `ItemView.body`: it runs its own queries (`getMessages`, `getRelated`), because the conversation is paged and live. Alternative: a dedicated route. Rejected: loses stacking, breadcrumb, deep link and kept state (brainstorm alternative A).

The chat item's `watch` must not raise "Content changed" on every new message. Its version is therefore constant (`chat`), and freshness comes from the chat's own live query (D4).

### D2. `DialogKind.Related` and "open or return"

`DialogKind` gains an optional `Related: Component<MainPanelProps>`; when present, `DialogFrame` renders it instead of `RelatedPanel` with `kind.groups`. The stack domain gains `openOrReturn(stack, ref)`: when `ref` is in the stack below the top, it returns the index to close above; otherwise it behaves as `openDialog`. The hook exposes `openOrReturn(ref)` using `closeAbove`, so Back semantics stay those of `planClose`. Only the chat uses it; `open` keeps its current behaviour for other kinds.

### D3. Feature layout

`apps/web/src/lib/features/chat/` follows the feature layout of `board` and `dialogs`:

- `domain/`: pure functions: composer model (text plus chip spans, insert and remove a chip, serialise to message text), routing line view from a `RoutingRecord`, related "In this conversation" grouping, mention trigger detection (`@`/`#` at a word start), forge item to chip mapping.
- `server/`: `chat.service.ts` (reads and writes over the ports), `chat-version.ts` (per-project version counters fed by events).
- `remote/`: `chat.remote.ts` only; reference resolution lives in `features/references` (below).
- `schemas/`: argument schemas shared by remote functions and client preflight.
- `hooks/`: `use-chat.svelte.ts` (messages, paging, live refresh), `use-composer.svelte.ts` (draft, pickers), `use-chat-scroll.svelte.ts` (scroll per project per tab).
- `components/`: `ChatMain.svelte`, `ChatRelated.svelte`, `MessageItem.svelte`, `RoutingLine.svelte`, `RedirectMenu.svelte`, `Composer.svelte`, `MentionPicker.svelte`, widget cards.

The reference chip, the rich text renderer and their remote functions form a feature of their own, `apps/web/src/lib/features/references/` (`components/ReferenceChip.svelte`, `components/RichText.svelte`, `remote/references.remote.ts` with `resolveRef` and `resolveForgeItem`, `domain/dialog-of.ts` mapping a reference to a dialog ref by asking the dialog registry whether the kind is registered). `features/dialogs` and `features/chat` both import it; it imports only the dialog registry lookup and the stack hook, so there is no cycle (`references` → `dialogs` registry; `chat` → `references`, `dialogs`).

### D4. Remote functions and request budget

| Function | Kind | Service call |
|---|---|---|
| `getMessages({ projectId, cursor? })` | `query` | `OrchestratorService.listMessages` (limit 30) |
| `watchChat(projectId)` | `query.live` | yields `{ latest, routing, items }` versions from `chat-version.ts` |
| `getRelated(projectId)` | `query` | `RequestsService.listWaiting`, `ChangesService.listChanges`, `ShapingsService.listShapings` (one call each); returns the three groups' rows plus a `changes` map of every change (including closed) with name, state, status line and waiting count, which Change cards and Shaping thread labels read (no per-widget read). Its size grows with the project's changes, not with the page; accepted (one row per change, a few fields) |
| `resolveRef` (`features/references`) | `query.batch` over `{ projectId, ref }` | one `ReferenceSearch.resolveMany` per project in the batch |
| `resolveForgeItem` (`features/references`) | `query.batch` over `{ projectId, kind, number }` | one `ForgePort.listOpenItems` per project in the batch |
| `searchRefs({ projectId, text })` | `query` | `ReferenceSearch.search` (limit 20) |
| `searchForge({ projectId, text })` | `query` | `ForgePort.searchItems`, or `listOpenItems` filtered by number when the text is a number |
| `sendMessage` | `form` | `OrchestratorService.postUserMessage` with the composer's idempotency key (a hidden field generated per composed message, kept until success); refreshes `getMessages({ projectId })` and reconnects `watchChat` in the same request |
| `redirectMessage` | `command` | `OrchestratorService.redirectMessage`; client applies `getMessages(...).withOverride` for the routing line; server refreshes `getMessages` and reconnects `watchChat` |

Every argument has a Valibot schema; project access is checked from the arguments as other features do. `chat-version.ts` subscribes to the `EventBus` in the app scope: `chat.message-posted` raises `latest`, `message.routed` raises `routing`, and `change.*`, `request.*`, `shaping.*`, `units.changed` raise `items`. The hook refreshes `getMessages` on `latest`/`routing` and `resolveRef` and `getRelated` on `items`. `resolveForgeItem` is never refreshed by versions: instances already resolved keep their value, and only chips that newly mount (opened chat, send, a new message, an older page) join a batch, so livespec events never call the forge (GitHub lists up to 10 pages). This follows §1b: a live query yields versions only and never runs per row.

Paging: the first page is `getMessages({ projectId })`; older pages are `getMessages({ projectId, cursor })` instances kept by the hook. A refresh after a new message refreshes the first page only; older pages are immutable except for routing, which `routing` refreshes on every loaded page (bounded by the number of loaded pages, not messages).

### D5. The composer stores chips as text

The draft is `{ text, key, prefill? }`: the message text with chip syntax (`@[label](ref:...)`), the idempotency key of the composed message (renewed whenever the text changes after a failed send, so an edited retry is not deduplicated to the old text), and the auto-prefilled text when the composer was filled automatically. The 20000-character limit is checked on the serialized text in code points, as the server counts it. It is saved through `useDialogDraft` under key `chat:<projectId>` (64 KiB limit; a refused save shows "draft not saved" and keeps the text). A draft whose text equals its `prefill` counts as empty, so the next opening replaces the prefill; it is not written until the user edits. The composer renders the text as editable segments: plain text spans and atomic chip elements. Alternative: a rich text editor library. Rejected: adds a dependency for a narrow need; the chip model is small and testable as pure functions.

Forge chips use labels of the form `#<n> <title>` with references `ref:issue/<n>@1` or `ref:pull-request/<n>@1`; version `1` is fixed until forge items are indexed (#231).

The prefill (brainstorm: chip of the dialog below) maps the dialog below to a reference through `features/references/domain/reference-of.ts`: a dialog kind equal to a reference kind maps directly (`request`, `unit`, `change` once their dialogs exist in #53–#56), and spec kinds map to `capability`/`requirement`/`document` by their doc id; others give no chip. Until #233 a spec chip resolves `not found` but still opens its spec dialog.

### D6. Rendering a reference

`ReferenceChip` takes a `Reference` and its stored label. Livespec kinds read `resolveRef`, forge kinds read `resolveForgeItem`. It shows a kind icon, the title (resolution title, else stored label), and a state badge; `changed` shows a "changed" mark with the referenced and current versions in the tooltip, `missing` shows `not found` (an unindexed item is indistinguishable from a removed one, so the chip does not claim deletion). A click opens the dialog when the dialog registry has the mapped kind, or the forge URL (built from the project's repository and the number, `rel="noopener noreferrer"`) in a new tab. A kind with no registered dialog yet (`request`, `change`, `unit` until #53–#56, `shaping` until #232) renders as a non-clickable chip with its title, never the raw text; it becomes clickable when that kind registers, with no change here. Client code may import the root entry of `@livespec/references` (pure reference and chip modules); `@livespec/references/server` stays forbidden in client code. `RichText` splits a text with `extractChips` and renders text segments as plain text (no HTML) and chips as `ReferenceChip`.

### D7. User redirect in the orchestrator

`OrchestratorService.redirectMessage(projectId, messageId, target)` where `target` is `{ decision: "reply" } | { decision: "attach", changeId } | { decision: "shape", shapingId? , title? }`:

1. The message must be a user message of the project (`message-not-found`) with a routing record (`routing-not-found`; a message still `routing…` cannot be redirected).
2. For a message not marked handed back, a target equal to the current routing returns the record unchanged (idempotent replay; no forward): same decision for `reply`, same change for `attach`, a current `shape` plus `shapings.holdsMessage` for `shape` with a Shaping (as `sameRouting` in `route-message.ts` does), and any current `shape` for `shape` with a title. A handed-back message is always redirected, except a `reply` while its current routing is `reply` and it is marked at the current attempt (`isHandedBack(p, id, routingAttempt(record))`; only a `reply` redirect produces that state), which is a no-op so a replayed "Just answer" submits once. No port change is needed: the mark is made at the current attempt and any later redirect clears it. The UI disables options equal to the current routing, so the no-op path serves replays.
3. `attach` reuses `attachRouting` (`tools/route-attach.ts`) with mode `redirect`, which forwards through `forward`, so the Input key uses the next routing attempt number (`chat:<p>:<m>:<n>`) and a not-started change appends to its context in the same transaction as the redirect. `shape` reuses `shapeRouting` with the target formatted as `ref:shaping/<id>@1` and a new key parameter, so a new Shaping uses `redirect:<projectId>:<messageId>:<n>`. `reply` stores the redirect, then marks the message handed back at the new attempt (`chat.markHandedBack`, reason `The user asked for an answer, not a routing.`) and submits it (`submitToConversation` with the note). The routing log and the chat store are separate stores, so the two writes are not one transaction; a stop between them leaves a `reply` redirect without a mark, and the next `reply` redirect of that message completes the mark and submission instead of answering "same target" (spec scenario "Stop between the redirect and the mark"). Without an actor on redirects, an unmarked current `reply` written by the orchestrator looks the same, so a network replay of "Just answer" that arrives after the orchestrator answered asks it once more; the UI disables "Just answer" while the routing is `reply`, so only a delayed replay can do this. Accepted. Reusing the hand-back mark gives crash safety for free: `pendingSubmissions` already returns handed-back messages not submitted at their attempt, whatever their thread, and `start()` resubmits them. The orchestrator's `route_message` then appends a redirect (Routing once for handed-back messages), and if it does not route, the fallback appends `reply`. "Just answer" therefore yields an answer, not only a label.
4. The redirect is stored with `RoutingLog.redirect`, which publishes `message.routed`.
5. A handed-back mark is cleared by the redirect (the attempt number rises), as Hand-back defines.

Refusals of `forward` and Shapings are returned with their codes (`change-closed`, `change-not-found`, `shaping-not-found`, ...). Span `orchestrator.redirect-message`. Alternative: call `route_message` from the UI. Rejected: it is a model tool, audited as the orchestrator, and refuses routed messages by design.

### D8. Forge port additions

`ForgePort.listOpenItems(repo)` and `searchItems(repo, text)` return `ForgeItemSummary { number, kind: "issue" | "pull-request", title, state: "open" | "closed" | "merged", url }`; search covers open and closed items, at most 50 hits. GitHub: `listOpenItems` reads `/repos/{o}/{r}/issues?state=open` (the same pages as `listOpenIssues`, keeping PRs); `searchItems` sends two `/search/issues` requests (`is:issue` and `is:pull-request`, since GitHub refuses a query with neither) and merges them by number. Gitea: `/repos/{o}/{r}/issues?state=open&type=` without the type filter for the list, and `q=<text>&state=all` without `type=issues` for the search. The fake `InMemoryForge` returns issues and PRs from its state. Alternative: new separate PR list methods. Rejected: two calls per picker query against one number space.

### D9. `change` item source

`changeItemSource: ItemSource<ChangesDb>` (the changes repository needs the outbox tables too) in `packages/changes/src/server/item-source.ts` handles `change.*` events and upserts the change with kind `change`, id the change id, version the change's `version`, title the name, text the context summary, state `not started`, the current phase id, `paused`, `merged` or `abandoned`, and the open flag while not closed. `@livespec/changes` gains a runtime dependency on `@livespec/references` (types only through `@livespec/references/server`, as `requests` and `units` do). The composition root adds it to the projector after `unitItemSource`.

### D10. Dialog actions and the Chat entry points

`features/dialogs` gains a small action registry (`registerDialogActions([{ id, label, needsProject, run({ projectId, stack }) }])`; `needsProject` replaces a page predicate because every action so far depends only on the project) rendered after the breadcrumb; the chat registers `Chat`, shown when the page has a project. The board gets a `Chat` button. The global `mod+j` binding is registered in the shortcut registry's global scope by the project layout inside an `$effect` that returns the unbind, so a remount does not register it twice; both call `openOrReturn({ kind: "chat", id: projectId })`.

### D11. Shapings without a reference kind

Until #232, a Shaping is shown as a label (title and status from `getRelated`), never as a chip: thread labels, `Running now` rows. `→ Shaping` routing lines show no title (the routing record stores no Shaping). `In this conversation` lists only referenceable items.

### D12. Testing approach for UI logic

The repository has no Svelte component test harness (no `@testing-library`, DOM shim or `mount`), and adding one would add a dependency. UI logic therefore lives in pure functions (`chipView`, `forgeChipView`, `textSegments`, `changeCardView`, `redirectOptions`, `pickerReducer`, `visibleActions`) tested with `bun test` under `tests/web/<feature>/`, and rendered behaviour is checked in Playwright (`tests/e2e/`) and journeys on the dev fixture. Tests live under `tests/web/` and `tests/repo/`, as in the rest of the repository.

### D13. Reference to dialog mapping

`dialogOf(ref)` maps reference kinds to dialog kinds with a table: `requirement → spec-requirement`, `capability → spec-capability`, `document` → `spec-product`, `spec-constraints`, `spec-decision` or `spec-term` by its doc id prefix, each with `formatSpecDialogId(projectId, docId)`; `request`, `change`, `unit` map to the same kind name. A mapped kind with no registered dialog gives `undefined` (non-clickable chip). `referenceOf` is its inverse for the prefill. Forge URLs need the forge kind, so `forgeUrl` takes the project's `ProjectRepo` (`RepoRef & { forge }`), read once per batch from the projects service.

### D14. Journeys and fixture

`seedChat({ projectId, messages, routing, forgeItems, changes?, requests?, shapings?, forge?: "unavailable" })` in the dev fixture stores messages through the orchestrator service (author `user` or `orchestrator`, widgets, threads), records routing and redirects through the routing log (tolerating `already-routed` when the application routed a thread reply itself), creates changes, requests and Shapings through their services, and places issues and PRs with fixed numbers in the forge fixture's `InMemoryForge` (`seedItem`); for `forge: "unavailable"` it leaves the project's connection unset, so the production project forge answers `unavailable`. It returns ids. Call counters come from `decorateChatService` and `decorateReferenceSearch` seams in the composition root. `seedSpecs` writes requirement texts holding a requirement chip, a change chip and an issue chip for the reference-chip journeys. Forge-link journeys assert the link target and `rel`, not the forge page. Journeys live in `tests/journeys/chat-*.journey.ts`, one per user scenario of the `ui-chat` delta spec and the user scenarios added to `ui-shell-dialogs` and `ui-specs-view`.

### D15. Apply-time decisions

- **Superseding dialog stack streams on the server.** SvelteKit 3.5.0 has no client API to close a `query.live` stream, so a stream the stack no longer needs used to stay open until garbage collection. A chat over a deep stack then ran out of the browser's six HTTP/1.1 connections. `watchItems` now takes `{ slot, gen, refs }`, where `slot` is `<tab id>/<chunk>`. A newer claim on a slot aborts the stream it replaces, and a claim with empty `refs` releases the slot. The client keeps the generation and the slots per hook instance and claims nothing during SSR.
- **Shared status-line helpers.** The status-line and status-text helpers that the board and the chat both use moved from `features/board/domain` to `lib/shared/domain`, so the chat no longer imports another feature's domain.
- **Forge picker failures.** `searchForge` reports `not-connected` when the project has no usable connection and `unavailable` when the forge read fails, so the picker can say which one happened.

## Risks / Trade-offs

- [The orchestrator runtime uses the unavailable model source until #194] → In development the conversation never answers; routing comes from `seedChat` and the fallback. Journeys seed every orchestrator message, so they do not depend on a model.
- [Forge reads on every chat render] → `resolveForgeItem` batches per project and the forge adapters already bound pages; the forge feature memoizes per request. A forge failure shows chips from their stored labels.
- [`#` chips of closed items, or beyond the 1000 open items GitHub lists, show "not open"] → Accepted until #231.
- [Spec chips do not resolve until #233] → They render from the stored label with state `not found`; clicking opens the spec dialog when the reference id maps to one.
- [Request, change and unit chips are not clickable until their dialogs exist (#53–#56)] → They show title and state; Change cards and routing targets show the same data without navigation. Journeys exercise clicking through spec dialogs, which exist.
- [Widget cards are reduced to Change, Request, Issue and PR] → The other cards render as chips; follow-up #234.
- [Redirect after delivery leaves the old Input with the previous change] → Stated in the routing line tooltip; the change's main agent can hand it back.
- [Changes created before the upgrade are not indexed until their next event] → Accepted (pre-release); see Migration Plan.
- [`@livespec/changes` depending on `@livespec/references`] → Same pattern as `requests` and `units`; the `change-lifecycle` package requirement is updated.

## Migration Plan

No data migration. The `change` item source indexes a change on its next `change.*` event; changes that exist before the upgrade and get no further event stay unindexed and their chips show the stored label with state `not found`. A backfill would need a write path into the index outside events, which `references` does not offer; it is left out (the workbench is pre-release). Rollback: revert the PR; the index rows of kind `change` are harmless.

## Open Questions

None.
