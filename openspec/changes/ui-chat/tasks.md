## 1. Forge port: open issues and pull requests together (`domain-contracts`, `forge-github`, `forge-gitea`)

Blocked by: none

- [x] 1.1 Add `ForgeItemSummary` and `listOpenItems(repo)` / `searchItems(repo, text)` to `ForgePort` (`packages/contracts/src/ports/forge/port.ts`); add the two scenarios of "ForgePort issues" to the contract suite (`packages/contracts/src/testing/forge.ts`), failing on the fake first
- [x] 1.2 Implement both in `InMemoryForge` (`packages/contracts/src/ports/forge/fake.ts`, `parts/issue-store.ts`, `parts/pull-store.ts`) until the contract suite passes on the fake; add a `seedItem(repo, { number, kind, title, state })` helper that places issue 12 or merged PR 30 and moves the shared number counter past it
- [x] 1.3 GitHub adapter (`packages/forge/src/github/issues.ts`, `forge.ts`): open items keep `pull_request` items as `pull-request`; items search sends `is:issue` and `is:pull-request` searches and merges by number (≤ 50); unit tests "Open items keep pull requests", "Items search covers both kinds"; re-record or extend the recorded exchanges so the contract suite passes offline
- [x] 1.4 Gitea adapter (`packages/forge/src/gitea/issues.ts`, `forge.ts`): same, search without `type`; unit tests and recorded exchanges; contract suite passes offline
- [x] 1.5 Update every other `ForgePort` implementation or stub the typecheck reports (`bun run typecheck`)

## 2. Change item source (`change-lifecycle`, `composition-root`)

Blocked by: none

- [x] 2.1 Add `@livespec/references` to `packages/changes/package.json` (`bun add` workspace dependency) and update `tests/repo/changes-entries.test.ts` to the five allowed runtime dependencies (contracts, references, store, kysely, valibot)
- [x] 2.2 `packages/changes/src/server/item-source.ts` `changeItemSource` over `change.*` events (state `not started`, `phase <id>`, `paused`, `merged`, `abandoned`; text = context summary; open flag), exported from the root entry; tests "Started change is indexed with its phase", "Not started and paused states", "Merged change is indexed closed" with the references projector on a test store
- [x] 2.3 Attach it in `apps/web/src/lib/server/composition/wire.ts` after `unitItemSource`; composition test "Change item source feeds the index"

## 3. User redirect (`orchestrator`)

Blocked by: none

- [x] 3.1 `packages/orchestrator/src/server/redirect.ts` `redirectMessage(deps, projectId, messageId, target)` with failing tests first (`redirect.test.ts` over `testing/testbed.ts`): every scenario of "User redirect", "User redirect to the same target" and "User redirect effects" (reply → started change with key `chat:p1:msg-3:2`; not-started change context append; new Shaping with key `redirect:…:<n>` and its replay; open Shaping; redirect to `reply` resubmits with `chat:p1:msg-10:2`; same target no-op; closed change, unknown change and declined Shaping refused; no routing and orchestrator message refused; hand-back mark cleared)
- [x] 3.2 Reuse `attachRouting` (mode `redirect`), `shapeRouting` (add a key parameter), `chat.markHandedBack` + `submitToConversation` for `reply`; equality as `sameRouting` (`shapings.holdsMessage`) with the answer-pending and unmarked-`reply` exceptions; store via `deps.routing.redirect`; add `redirectMessage` to `OrchestratorService` with span `orchestrator.redirect-message`; export `RedirectTarget`, `ANSWER_REDIRECT_REASON` and `ServiceErrorCode` from the root entry
- [x] 3.4 Tests for "User redirect to an answer": top-level `msg-10` resubmitted with `chat:p1:msg-10:3`; thread message resubmitted top-level; "Replayed answer redirect"; "Stop between the redirect and the mark"; restart resubmits once (`start()` over `pendingSubmissions`); "Handed-back message back to its change"
- [x] 3.3 Logs carry ids and codes only (extend `logs.test.ts`)

## 4. Dialog shell: own related panel and open-or-return (`ui-shell-dialogs`)

Blocked by: none

- [x] 4.1 `openOrReturn(stack, ref)` in `apps/web/src/lib/features/dialogs/domain/stack.ts` returning `{ kind: "none" | "close-above", index } | { kind: "open", stack }`; unit tests "Return closes the dialogs above", "Not in the stack opens on top", top is a no-op
- [x] 4.2 `DialogStackHook.openOrReturn(ref)` in `hooks/use-dialog-stack.svelte.ts` using `closeAbove`/`open`
- [x] 4.3 Optional `Related` component on `DialogKind` (`dialog-kind.ts`); `DialogFrame.svelte` renders it instead of `RelatedPanel`; the dev fixture kind gains a `Related` variant (`fixture-related`) for the Playwright check in group 9
- [x] 4.4 Dialog action registry (`registerDialogActions`, `features/dialogs/actions.ts`) rendered after the breadcrumb in `DialogFrame.svelte`, project actions hidden on pages without a project; pure `visibleActions(actions, projectId)` tested in `tests/web/dialogs/actions.test.ts`

## 5. Shared reference chips (`ui-shell-dialogs`, `ui-specs-view`)

Blocked by: 1, 4

- [x] 5.1 `apps/web/src/lib/features/references/domain/`: `reference-of.ts` (dialog ref → reference: kinds equal to reference kinds, spec kinds by doc id) and `dialog-of.ts` (reference → dialog ref when the dialog registry has the kind), forge URL from repository and number; unit tests
- [x] 5.2 `features/references/server` and `remote/references.remote.ts`: `resolveRef` (`query.batch` → one `ReferenceSearch.resolveMany` per project) and `resolveForgeItem` (`query.batch` → one `listOpenItems` per project through `ProjectForge`, `unavailable` → stored label), schemas in `schemas/`, project existence check (404); unit tests for grouping by project and one service call per batch
- [x] 5.3 `components/ReferenceChip.svelte` (kind icon, title or stored label, state, `changed`/`not found`, forge `open`/`not open`, path tooltip, `Tab`/`Enter`, dialog via the stack hook or forge link with `rel="noopener noreferrer"`, non-clickable for unregistered kinds) and `RichText.svelte` (plain text plus chips from `extractChips`, no `{@html}`); their display logic lives in pure `chipView`, `forgeChipView` and `textSegments` functions tested in `tests/web/references/` per scenario of "Reference chip content" and "Forge reference chips"
- [x] 5.4 Spec dialogs render texts through `RichText` (`features/specs/components/RequirementMain.svelte`, `DecisionMain.svelte`, `TextDocMain.svelte`, `TermMain.svelte`, `CapabilityMain.svelte`); test "Requirement text shows chips"; `seedSpecs` writes requirement texts holding a requirement chip, a change chip (`ref:change/<id>@<v>`) and an issue chip for the reference-chip journeys

## 6. Chat domain and server (`ui-chat`)

Blocked by: 1, 2, 3

- [x] 6.1 `apps/web/src/lib/features/chat/domain/`: composer model (segments, insert chip, remove chip on `Backspace`, serialise to text, length in code points, trigger detection for `@`/`#` at a word start, draft `{ text, key, prefill? }` with "prefill counts as empty" and key renewal on text change), Shaping label view, routing line view from a `RoutingRecord`, related "In this conversation" grouping (chips, widgets and threads; distinct, by kind); unit tests per scenario of "Livespec references in the composer", "Forge references in the composer", "Routing line", "Composer prefilled from the dialog below", "One message per composed text"
- [x] 6.2 `server/chat.service.ts`: `messages(projectId, cursor?)` (limit 30 via `listMessages`), `related(projectId)` (one `listWaiting`, one `listChanges`, one `listShapings`; three groups plus a map of every change, closed included, with state, status line and waiting count, and of Shapings with title and status), `send` (with idempotency key), `redirect`, `searchRefs`, `searchForge` (empty/digits → `listOpenItems` filter; text → `searchItems`; `Forge not connected` result on `unavailable`); tests over the services' in-memory fakes and `InMemoryForge`, asserting one call per read
- [x] 6.3 `server/chat-version.ts`: per-project counters `{ latest, routing, items }` fed by `chat.message-posted`, `message.routed`, `change.*`, `request.*`, `shaping.*`, `units.changed`; `chatVersions(projectId, abort)` generator; tests: moves on own project's events, ignores others, stops after abort
- [x] 6.4 Bind the chat service and version counters in the composition root (`tokens.ts`, `wire.ts`) with subscription release on dispose; composition test "Chat services resolve"

## 7. Chat remote functions and UI (`ui-chat`)

Blocked by: 4, 5, 6

- [x] 7.1 `schemas/` (project id, page, send form with 1–20000 chars, not blank, idempotency key; redirect target; search text) and `remote/chat.remote.ts`: `getMessages`, `watchChat` (app scope, abort before first await), `getRelated`, `searchRefs`, `searchForge`, `sendMessage` (`form`, refresh first page, reconnect `watchChat`, `invalid` for text issues), `redirectMessage` (`command`, `requested(getMessages, LIMIT).refreshAll()`, reconnect `watchChat`); tests for refusals (404 unknown project)
- [x] 7.2 Register dialog kind `chat` (`features/chat/kinds.ts`, `routes/dialog-kinds.ts`) with a `DialogItemSource` that returns title `Chat` and a constant version, "Not found" for unknown projects
- [x] 7.3 Hooks: `use-chat.svelte.ts` (first page plus older pages; refresh `getMessages` on `latest`/`routing`, `resolveRef` and `getRelated` on `items`; `resolveForgeItem` only on open and after send), `use-composer.svelte.ts` (draft via `useDialogDraft` key `chat:<projectId>`, prefill when empty and not saved until edited, idempotency key per composed message, pickers, send, "draft not saved"), `use-chat-scroll.svelte.ts` (scroll per project per tab, `New messages`)
- [x] 7.4 Components: `ChatMain` (conversation, change thread chips and Shaping thread labels, `Reply`, load older on scroll), `MessageItem` (`RichText`), `RoutingLine` (redirect tooltip) + `RedirectMenu` (options equal to the current routing disabled, override with `withOverride`, rollback and reason on refusal, change search lists changes not closed), `Composer` + `MentionPicker` (`@` and `#`, keyboard, `Enter` chooses in an open picker, `Esc` closes picker only), widget cards (Change, Request, Issue/PR; others as chips), `ChatRelated` (three groups, `None`, rows as `ReferenceChip`); display logic (card views, menu option states, picker keyboard reducer) in `domain/` tested in `tests/web/chat/`
- [x] 7.5 Open the chat: `Chat` button on the board (`features/board/components/BoardList.svelte`, `ui-board` "Chat from the board"), the `Chat` dialog action (registry of 4.4), global `Ctrl/Meta+J` registered by the project layout (no-op without a project), all through `openOrReturn`
- [x] 7.6 `features/chat/index.ts` exports; `bun run typecheck` and `bun run lint` clean

## 8. Dev fixture and seeds

Blocked by: 2, 6, 7

- [x] 8.1 Reuse the forge fixture (`features/dev-fixture/server/forge-fixture.ts`): `seedChat` seeds an account and connection for the project so the production project forge resolves to the fixture's `InMemoryForge`, or leaves the connection unset for `forge: "unavailable"`; add `decorateChatService` and `decorateReferenceSearch` seams to `UiAdapters`/`AppAdapters` (`compose.ts`, `wire.ts`) for the call counters
- [x] 8.2 `seedChat({ projectId, messages, routing, forgeItems, changes?, requests?, shapings?, forge?: "unavailable" })` command in `fixture.remote.ts` storing messages (threads, widgets) through the orchestrator service, routing and redirects through the routing log, changes, requests and Shapings through their services, forge items in the fixture forge or an unavailable forge; returns ids; unit test over in-memory deps; fixture commands for the live Playwright checks (post a message, route it, answer a request, open a request, merge a change)
- [x] 8.3 `resetFixture` clears chat messages, routing records and fixture forge items; `tests/journeys/support/seed.ts` `seedChat` helper; add `seedChat` to `SEED_ALLOWED` in `tests/repo/journeys-check.ts`; repository fixture `tests/repo/fixtures/journeys/good-seed-chat/` with a case in `tests/repo/journeys.test.ts`

## 9. Playwright technical checks

Blocked by: 7, 8

- [x] 9.1 `tests/e2e/chat-request-count.e2e.ts`: "One and thirty messages" (same remote requests and service calls; counts through a fixture counter command)
- [x] 9.2 `tests/e2e/chat-live.e2e.ts` (changes made by fixture commands while the page is open): "New message arrives live", "New messages control", "New message raises no banner", "Widget updates live", "Routing arrives live", "Waiting list updates live", "Refused redirect" (merge after the menu opened), "Live stream yields versions only", "Live stream stops on disconnect", "Change event does not read the forge", "New forge chip is resolved once"
- [x] 9.3 `tests/e2e/chat-remote.e2e.ts`: "Send refreshes in the same request", "Redirect refreshes in the same request", "Unknown project is refused", "Retry stores one message", "Edited text after a failed send", idle `watchChat` stays open on the compiled binary
- [x] 9.4 `tests/e2e/reference-chips.e2e.ts`: "Chips resolve in one batch" (1 vs 25 chips), "Markup in text is not rendered", "Chip shows title and state", "Item not in the index", "Open pull request chip", "Closed issue chip", "Forge unreachable" (rendered DOM), the path tooltip on hover and keyboard focus and the disclosure button of an unclickable chip, "Kind with its own related panel" (fixture `Related` kind)

## 10. User journeys

Blocked by: 7, 8

- [x] 10.1 `tests/journeys/chat-open.journey.ts`: Chat opens from the board; Chat of an unknown project; Chat opens over a dialog; Opening the chat returns to it; Shortcut in the composer; Prefilled chip; Draft is kept; Untouched prefill is replaced; Draft survives closing; Scroll position survives closing; Chat action in a dialog header; Board offers Chat
- [x] 10.2 `tests/journeys/chat-compose.journey.ts`: Send a message; Blank message is refused; Too long message is refused; Reply goes to the thread; Choose a request; Kind prefix; Escape closes the picker only; Chip removed as a whole; Issues and pull requests together; Choose a pull request; Typed number stays text; No forge connection
- [x] 10.3 `tests/journeys/chat-read.journey.ts`: Older messages load on scroll; Widget shows the current state; Widget of an abandoned change; Change card content; Attached message; Command routing; Redirected routing; Not routed yet; Waiting request is listed; Running now; Empty groups; Referenced items are listed once
- [x] 10.4 `tests/journeys/chat-redirect.journey.ts`: Redirect to a change; Redirect to a new Shaping; Redirect to an open Shaping; Just answer; Current routing is disabled
- [x] 10.5 `tests/journeys/reference-chips.journey.ts`: Chip in a text; Chip opens the item; Forge chip opens the forge; Requirement text shows chips
- [x] 10.8 Fix the dialog stack's live streams: close the previous `watchItems` streams when the stack changes (`apps/web/src/lib/features/dialogs/hooks/use-stack-versions.svelte.ts`), so a chat over a stack of two or more dialogs is not starved of connections (`ui-shell-dialogs` "Live data over SSE": a stream stops listening when its client disconnects); Playwright check in `tests/e2e/` that the chat loads over a three-dialog stack and that superseded streams are closed
- [x] 10.6 Record with `bun run test:journeys --workers 1`, commit `.e2e/cache/` entries; `bun run test:journeys:replay` passes
- [x] 10.7 Add the scenario ↔ journey matrix to `apply.md`, and run the full gate `bun run check`

## 11. Post-review polish (apply iteration 2)

Blocked by: 10

- [ ] 11.1 Chat dialog notices a removed project: the chat item source's version and `watch` follow `project.removed` for its project, so the frame shows "Content changed" and Reload gives "Not found"; test "Project removed while the chat is open" (bun test on the item source + Playwright)
- [ ] 11.2 Forge picker: `searchForge` tells a missing connection (`Forge not connected`) from a forge read error (`Forge unavailable`); tests "Forge read fails" (service + Playwright)
- [ ] 11.3 Forge chip without a link shows its stored label on hover and keyboard focus (same tooltip as livespec chips); scenario "Unresolved forge chip label on focus" (ui-shell-dialogs "Forge chip without a link")
- [ ] 11.4 Related panel when messages fail: `In this conversation` says `Unavailable`, the other groups still show; test "Messages unavailable" (Playwright with an aborted `getMessages`)
- [ ] 11.5 Split `chat.service.ts`: view mapping and `relatedView` move to `features/chat/server/chat-views.ts` (or domain); the status-line helpers it takes from `features/board/domain` move to a shared module both features import
- [ ] 11.6 Forge adapters: one item mapping shared by `toIssueSummary` and `toItemSummary` per adapter, no duplicated fields
- [ ] 11.7 Tests: invalid Shaping title on the redirect path stores nothing (orchestrator); the composed reset test seeds all three newly cleared orchestrator tables; `tabTo` in `reference-chips.e2e.ts` focuses deterministically (no reliance on focus wrap)
- [ ] 11.8 Journeys (one per new `WHEN the user` scenario, titled `<Requirement> / <Scenario>`, seeds in `beforeEach`): `Forge picker failures / Forge read fails` (chat-compose), `Forge chip without a link / Unresolved forge chip label on focus` (reference-chips); "Project removed while the chat is open" and "Messages unavailable" are not user-actor scenarios and stay in Playwright; record, replay all, commit `.e2e/cache/`; update the scenario ↔ journey matrix in `apply.md`
