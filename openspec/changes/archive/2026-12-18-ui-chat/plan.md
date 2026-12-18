# Project Chat Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`ui-chat`, `ui-shell-dialogs`, `orchestrator`, `domain-contracts`, `forge-github`, `forge-gitea`, `change-lifecycle`, `composition-root`, `ui-specs-view`, `ui-board`, `user-journeys`) and `design.md`.

**Goal:** Ship the project chat dialog with live widgets, `@`/`#` references, routing lines with a one-action redirect, and interactive reference chips in every dialog.

**Architecture:** Package work adds the user redirect (`@livespec/orchestrator`), combined issue/PR reads on `ForgePort` (contracts, GitHub, Gitea), and a `change` item source (`@livespec/changes`). In `apps/web`, the `dialogs` feature gains "open or return", per-kind related panels and dialog actions. A new `references` feature owns the shared chip, rich text and batched resolution. A new `chat` feature has pure domain functions, one service, thin remote functions, hooks and components, wired in the composition root and exercised through the dev fixture.

**Tech Stack:** Bun, TypeScript, Kysely/SQLite, SvelteKit 3 remote functions (`query`, `query.batch`, `query.live`, `form`, `command`), Svelte 5, Valibot, `bun test`, Playwright, e2e Army.

## Global Constraints

- Bun only, exact versions. No external dependency (this includes no Svelte component test harness: UI logic is tested as pure functions, rendered behaviour in Playwright and journeys, design D12). The only new workspace dependency is `@livespec/changes` → `@livespec/references`. No DB migration.
- Tests live where the repository keeps them: package tests next to package sources (`packages/*/src/**/*.test.ts`), web tests in `tests/web/<feature>/`, repository tests in `tests/repo/`, Playwright in `tests/e2e/`, journeys in `tests/journeys/`. Import web code from tests by relative path, as `tests/web/dialogs/kinds.test.ts` does.
- `.remote.ts` files live only in `features/<f>/remote/`, export only remote functions and stay thin. Every argument has a Valibot schema, never `'unchecked'`. Project access is checked from the arguments.
- No read per row. The chat makes one `getMessages`, one `getRelated`, at most one `resolveRef` batch and at most one `resolveForgeItem` batch per render. A live query yields versions only.
- Mutations declare their refreshes in the same request:
  - `sendMessage` refreshes the first page and reconnects `watchChat`.
  - `redirectMessage` uses a `withOverride` on the client, plus `requested(getMessages, LIMIT).refreshAll()` and a `watchChat` reconnect.
- Use `#lib` imports in `apps/web`. Lint is strict in production code. Any suppression needs a `lint/exceptions.json` entry and owner approval (ask first).
- Text around chips is plain text. No `{@html}` anywhere in this change.
- Forge links are built from the project's repository and the number, never from message text, and use `target="_blank" rel="noopener noreferrer"`.
- Fixed copy:
  - Dialog and actions: dialog title `Chat`. Related groups `Waiting for you`, `Running now`, `In this conversation`. Empty group `None`. Authors `You` / `Orchestrator`. `New messages`. `Reply`. `Send`. `Redirect`.
  - Redirect options: `Send to change…`, `Open a Shaping`, `Add to Shaping…`, `Just answer`.
  - Routing lines: `→ answered`, `→ command`, `→ Shaping`, `routing…`, `redirected`.
  - Chip states: `changed`, `not found`, `not open`.
  - Messages: `Forge not connected`, the composer errors (empty, too long, `draft not saved`), the hand-back reason `The user asked for an answer, not a routing.`
- Limits:
  - Page size 30.
  - Message text up to 20000 code points of the stored text, chips included.
  - Shaping title 1 to 120 characters.
  - Items search returns at most 50 hits.
  - Draft limit 64 KiB (existing).
- Shortcut: `Ctrl+J` / `Meta+J` in the global scope, a no-op without a project.
- Journeys: one per `WHEN the user …` scenario, titled `<Requirement> / <Scenario>`. They use `agent.act` and `expect`, are seeded only through `tests/journeys/support/seed.ts`, and their recorded `.e2e/cache/` is committed.

## Review Focus

- **Double `Enter` or a send retried after a lost response.** One message is stored because the idempotency key is kept per composed text. Owner: Task 6 (`tests/web/chat/composer.test.ts` "key kept across retries, renewed on edit") and Task 9 (`chat-remote.e2e.ts` "Retry stores one message").
- **Chips whose label holds `]` or `\`, and text holding `@[x](ref:widget/w@1)`.** The first must round-trip; the second stays plain text. Owner: Task 6 (`tests/web/chat/composer.test.ts` "label escaping round-trips", "broken chip stays text") and Task 5 (`tests/web/references/text-segments.test.ts`).
- **Redirect clicked twice quickly, or after the target closed.** The second redirect is a no-op or a refusal; the line rolls back and shows the reason, and no extra Input or submission appears. Owner: Task 3 (`redirect.test.ts` "Replayed redirect to a new Shaping", "Replayed answer redirect", "Stop between the redirect and the mark") and Task 9 ("Refused redirect").
- **Forge unavailable mid-session.** Chips keep their stored labels and links, and the picker says `Forge unavailable` (or `Forge not connected` when the project has no usable connection). Nothing throws. Owner: Task 5 (`tests/web/references/references.service.test.ts` "unavailable forge keeps stored labels") and Task 6 (`tests/web/chat/chat.service.test.ts` "searchForge unavailable").
- **A deep link `d=chat:p&d=x&d=chat:p` that holds two chats.** "Open or return" returns to the top-most chat, and nothing crashes. Owner: Task 4 (`tests/web/dialogs/stack.test.ts` "openOrReturn picks the highest match").

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `ForgeItemSummary` | new | `{ readonly number: number; readonly kind: "issue" \| "pull-request"; readonly title: string; readonly state: "open" \| "closed" \| "merged"; readonly url: string }` | yes (`@livespec/contracts`) |
| `ForgePort.listOpenItems` | new | `listOpenItems(repo: RepoRef): F<readonly ForgeItemSummary[]>`: open issues and PRs | yes |
| `ForgePort.searchItems` | new | `searchItems(repo: RepoRef, text: string): F<readonly ForgeItemSummary[]>`: open and closed, ≤ 50, both kinds | yes |
| `mergeItemHits` / `ITEM_SEARCH_LIMIT` | new (deviation, internal) | `mergeItemHits(issues: readonly ForgeItemSummary[], pulls: readonly ForgeItemSummary[]): readonly ForgeItemSummary[]` (dedup by number, interleave kinds, cap `ITEM_SEARCH_LIMIT = 50`) in `ports/forge/port.ts`; added in Task 1 fix round so GitHub and the fake share the both-kinds cap rule | no |
| `InMemoryForge.seedItem` | new | `seedItem(repo: RepoRef, item: { number: number; kind: "issue" \| "pull-request"; title: string; state: "open" \| "closed" \| "merged" }): void`; test and fixture helper, places an item at a fixed number | no (fake only) |
| `changeItemSource` | new | `ItemSource<ChangesDb>` (`ChangesDb = OutboxTables & ChangesTables`, what `sqliteChangeRepositories` takes), `name: "changes"`, `eventTypes`: every `change.*` type; upsert `{ kind: "change", id, version, title: name, path: "", text: context.summary, state: "not started" \| "paused" \| \`phase ${phaseId}\` \| "merged" \| "abandoned", open: stage !== "closed", updatedAt: event.occurredAt }` | yes (`@livespec/changes` export) |
| `RedirectTarget` | new | `{ decision: "reply" } \| { decision: "attach"; changeId: ChangeId } \| { decision: "shape"; shapingId: ShapingId } \| { decision: "shape"; title: string }` | yes (`@livespec/orchestrator`) |
| `OrchestratorService.redirectMessage` | new | `redirectMessage(projectId: ProjectId, messageId: string, target: RedirectTarget): Async<RoutingRecord, ServiceErrorCode>` (`ServiceErrorCode` already includes `message-not-found`, `routing-not-found`, `invalid-routing`, `change-not-found`, `change-closed`, `shaping-not-found`) | yes |
| `ANSWER_REDIRECT_REASON` | new | `"The user asked for an answer, not a routing."` | yes (root export) |
| `shapeRouting` | modified | gains an optional `key?: string` parameter (default `route:<projectId>:<messageId>`) | no |
| `openOrReturn` (stack domain) | new | `openOrReturn(stack: DialogStack, ref: DialogRef): { kind: "none" } \| { kind: "close-above"; index: number } \| { kind: "open"; stack: DialogStack }`; matches the highest entry equal to `ref` | no |
| `DialogStackHook.openOrReturn` | new | `openOrReturn(ref: DialogRef): void` | no |
| `watchItems` remote argument | modified (deviation, internal) | `{ slot: string /* <tabId>/<chunk>, 1–100 chars */; gen: number /* integer ≥ 0 */; refs: DialogRef[] /* ≤ 32; empty = release the slot */ }`; a newer claim on a slot aborts the stream it replaces. Added in Task 10.8: SvelteKit 3.5.0 has no client API to close a `query.live` stream | no |
| `DialogKind.Related` | new (optional field) | `Related?: Component<MainPanelProps>` | no |
| `DialogAction` / `registerDialogActions` / `visibleActions` | new | `type DialogAction = { id: string; label: string; needsProject: boolean; run(ctx: { projectId: string; stack: DialogStackHook }): void }`; `registerDialogActions(list: readonly DialogAction[]): void`; `dialogActions(): readonly DialogAction[]`; `visibleActions(list, projectId: string \| undefined): readonly DialogAction[]` (design D10) | no |
| `referenceOf` | new | `referenceOf(ref: DialogRef): Reference \| undefined` (features/references/domain) | no |
| `dialogOf` | new | `dialogOf(ref: Reference, projectId: ProjectId, has: (kind: string) => boolean): DialogRef \| undefined`; table: `requirement` → `spec-requirement`, `capability` → `spec-capability`, `document` → `spec-product` / `spec-constraints` / `spec-decision` / `spec-term` by doc id, ids via `formatSpecDialogId(projectId, docId)`; `request`, `change`, `unit` → same kind name, id unchanged; `undefined` when `has(kind)` is false (design D13) | no |
| `forgeUrl` | new | `forgeUrl(repo: ProjectRepo, kind: "issue" \| "pull-request", number: number): string` (`github`: `https://{host}/{o}/{r}/issues/{n}` or `/pull/{n}`; `gitea`: `https://{host}/{o}/{r}/issues/{n}` or `/pulls/{n}`) | no |
| `chipView` | new | `chipView(label: string, view: RefView \| undefined, clickable: boolean): { title: string; kind: string; state?: string; marks: readonly ("changed" \| "not found")[]; path?: string; clickable: boolean }` | no |
| `forgeChipView` | new | `forgeChipView(label: string, view: ForgeItemView \| undefined, number: string, kind: "issue" \| "pull-request"): { number: string; kindLabel: "issue" \| "PR"; title: string; state: string /* "open" \| "not open" \| "" */; href: string \| undefined }` (`number` is the displayed id; an unresolved chip still needs `#n` and the kind) | no |
| `textSegments` | new | `textSegments(text: string): readonly ({ kind: "text"; text: string } \| { kind: "chip"; label: string; ref: Reference; forge: boolean })[]` | no |
| `RefView` | new | `{ status: "current" \| "changed"; kind; title; path; state; open; referencedVersion; version } \| { status: "missing"; referencedVersion }` (serialisable `Resolution`) | no (remote payload) |
| `ForgeItemView` | new | `{ status: "open"; number; kind; title; state; url: string } \| { status: "not-open" \| "unavailable"; number; kind; url: string }` (URL always set, from `forgeUrl`) | no (remote payload) |
| Remote `resolveRef` | new | `query.batch(v.object({ projectId, ref: v.string() /* reference text */ }), …) → RefView` | no |
| Remote `resolveForgeItem` | new | `query.batch(v.object({ projectId, kind: v.picklist(["issue","pull-request"]), number: v.pipe(v.number(), v.integer(), v.minValue(1)) }), …) → ForgeItemView` | no |
| `ComposerDraft` | new | `{ text: string; key: string; prefill?: string }` (Valibot `composerDraftSchema`) | no |
| `ChatEntryView` | new | `{ message: { id; author: "user" \| "orchestrator"; text; at: string; widgets: readonly string[]; thread?: { kind: "change" \| "shaping"; id: string }; replyTo?: string }; routing?: { current: RoutingView; history: readonly RoutingView[] } }`, where `RoutingView = { decision: "reply" \| "command" \| "attach" \| "shape"; changeId?: string; at: string }` | no (remote payload) |
| `ChatPageView` | new | `{ entries: readonly ChatEntryView[]; next?: string }` (newest first, as `listMessages`) | no |
| `RelatedView` | new | `{ waiting: readonly { id; ask; whyNow; kind }[]; running: readonly { kind: "change" \| "shaping"; id; title; status }[]; changes: Record<string, { name; state; statusLine; waiting: number; closed: boolean }>; shapings: Record<string, { title; status; open: boolean }> }` | no |
| `ChatVersions` | new | `{ latest: number; routing: number; items: number }` per project | no |
| `ChatVersionCounters` | new | `{ current(p: ProjectId): ChatVersions; watch(p: ProjectId, abort: AbortSignal): AsyncGenerator<ChatVersions>; dispose(): void }`, built by `createChatVersionCounters(bus: EventBus)` | no |
| `changeCardView`, `redirectOptions`, `pickerReducer` | new | `changeCardView(id: string, related: RelatedView): { name; state; statusLine?; waiting?: string /* "1 waiting" */ } \| undefined`; `redirectOptions(current: RoutingView): readonly { id: "change" \| "new-shaping" \| "add-shaping" \| "answer"; label: string; disabled: boolean }[]`; `pickerReducer(state: { open: boolean; index: number; count: number }, key: "ArrowUp" \| "ArrowDown" \| "Enter" \| "Tab" \| "Escape"): { state; action?: "choose" \| "close" }` | no |
| `AppAdapters.decorateChatService`, `decorateReferenceSearch`, `decorateChatVersions` / `UiAdapters` | new / modified | `decorateChatService?: (s: ChatService) => ChatService`; `decorateReferenceSearch?: (s: ReferenceSearch) => ReferenceSearch`; `decorateChatVersions?: (c: ChatVersionCounters) => ChatVersionCounters` (deviation, internal: added in Task 8 so `chatCalls().versions` counts stream reads); `UiAdapters.referenceSources` passed on by `composeApp` (deviation, internal: added in Task 9 so the dev fixture indexes items with real paths); `UiAdapters` gains both and `composeApp` passes them on (dev counters) | no |
| `ChatService` | new | `{ messages(p, cursor?): Async<ChatPageView, "invalid-cursor">; related(p): Promise<RelatedView>; send(p, input: { text; key; thread?; replyTo? }): Async<ChatEntryView, "invalid-message">; redirect(p, messageId, target: RedirectTarget): Async<RoutingView, ServiceErrorCode>; searchRefs(p, text): Promise<readonly SearchResult[]>; searchForge(p, text): Promise<{ ok: true; items: readonly ForgeItemSummary[] } \| { ok: false; reason: "not-connected" \| "unavailable" }> }` (deviation, internal: Task 11.2 tells a missing connection from a forge read error) | no |
| Remote `getMessages`, `watchChat`, `getRelated`, `searchRefs`, `searchForge`, `sendMessage`, `redirectMessage` | new | `query(v.object({ projectId, cursor?: v.string() })) → ChatPageView`; `query.live(projectIdSchema) → ChatVersions`; `query(projectIdSchema) → RelatedView`; `query(v.object({ projectId, text: v.pipe(v.string(), v.maxLength(200)) }))`; `form(sendSchema)` with fields `projectId`, `text`, `key`, `thread?`, `replyTo?`; `command(redirectSchema)` with `{ projectId, messageId, target }` | no |
| `ChatServiceToken`, `ChatVersionsToken` | new | `token<ChatService>("Chat")`, `token<ChatVersionCounters>("ChatVersions")` | no |
| Fixture `seedChat` | new | `seedChat({ repo?: string; /* connects a fixture forge account unless forge is "unavailable" */ changes?: { name; start?: boolean; phase?: string; abandon?: boolean; merge?: boolean }[]; requests?: { change: string; ask: string; whyNow: string }[]; shapings?: { title: string }[]; forgeItems?: { number; kind; title; state }[]; forge?: "unavailable"; messages: { author: "user" \| "orchestrator"; text: string; widgets?: string[]; thread?: string; routing?: { decision; change?: string }; redirects?: { decision; change?: string }[] }[] }) → { projectId: string; ids: Record<string, string> }` (`text` may hold `{change:name}`/`{request:ask}` placeholders the fixture replaces with chips) | no (dev only) |
| Fixture live commands | new | `chatPost({ projectId, author, text })`, `chatRoute({ projectId, messageId, decision })`, `chatAnswerRequest({ projectId, requestId })`, `chatOpenRequest({ projectId, change })`, `chatMergeChange({ projectId, changeId })`, `chatCalls() → { listMessages; resolveMany; forgeLists; related; versions }` | no (dev only) |

---

## Task 1: Forge port combined reads — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4, 1.5
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/ports/forge/{port.ts,fake.ts,parts/issue-store.ts,parts/pull-store.ts}`, `packages/contracts/src/testing/forge.ts`, `packages/forge/src/github/{issues.ts,forge.ts,mapping.ts}`, `packages/forge/src/gitea/{issues.ts,forge.ts,mapping.ts}`, the recorded exchanges of both adapters, every other `ForgePort` implementation `bun run typecheck` reports
- Test: `packages/forge/src/github/forge.test.ts`, `packages/forge/src/gitea/forge-issues.test.ts`, `packages/contracts/src/ports/forge/fake.test.ts` (create if absent)

**Interfaces:**
- Produces: `ForgeItemSummary`, `ForgePort.listOpenItems`, `ForgePort.searchItems`, `InMemoryForge.seedItem` (Contracts).

- [ ] **Step 1:** Add two contract cases:
  - `"open issues and pull requests are listed together"`: two issues and one PR are created and one issue is closed. The open items are the open issue (`issue`) and the PR (`pull-request`), with no closed issue.
  - `"search finds a pull request by its title"`: retry within the settle time; the hit has kind `pull-request`.

  Run `bun test packages/contracts`. Expect FAIL on the fake.
- [ ] **Step 2:** Add the type and the two methods to `ForgePort`.
  - Add `listOpen` and `search` to `PullStore`, and an insert at a fixed number to `IssueStore` and `PullStore`.
  - Implement both methods in `InMemoryForge` over the two stores, with state `merged` for merged PRs.
  - Add `seedItem`: it refuses a number already used and an issue with state `merged`, and raises the repository's shared number counter past the seeded number so later `createIssue`/`createPullRequest` calls never collide.
  - Fake test: `seedItem` places PR 30 with state `merged`, and `searchItems` returns it.

  Run `bun test packages/contracts`. Expect PASS.
- [ ] **Step 3:** Add GitHub tests:
  - `"open items keep pull requests"`
  - `"items search covers both kinds"`: exactly two requests to `/search/issues`, with q `login repo:o/r is:issue` and q `login repo:o/r is:pull-request`. The results are merged by number and capped at 50.
  - `"merged pull request state"`: a hit with `pull_request.merged_at` has state `merged`.

  Implement `listOpenItems` (the same pages as `listOpenIssues`, without the PR filter), `searchItems` and `toItemSummary`. Run `bun test packages/forge/src/github`. Expect PASS.
- [ ] **Step 4:** Add Gitea tests:
  - `"open items keep pull requests"`
  - `"items search is one request"`: `/repos/acme/app/issues` with `q=login`, `state=all`, `limit=50` and no `type`.
  - `"merged pull request state"`: `pull_request.merged: true`.

  Implement them. Run `bun test packages/forge/src/gitea`. Expect PASS.
- [ ] **Step 5:** Extend the recorded exchanges so that both contract suites pass offline.
  - Use record mode where a sandbox exists. Otherwise add the exchanges by hand, in the order the replay consumes them: GitHub search sends two requests per poll.
  - Note hand-added exchanges in the commit body.

  Run `bun test packages/forge`. Expect PASS.
- [ ] **Step 6:** Run `bun run typecheck` and fix every other `ForgePort` implementation. Commit `feat(forge): list and search issues and pull requests together`.

---

## Task 2: Change item source — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/changes/src/server/item-source.ts`, `packages/changes/src/server/item-source.test.ts`
- Modify: `packages/changes/package.json`, `packages/changes/src/index.ts`, `tests/repo/changes-entries.test.ts`, `apps/web/src/lib/server/composition/wire.ts`, `tests/web/composition/units.test.ts` (or a new `tests/web/composition/changes-index.test.ts`)

**Interfaces:**
- Produces: `changeItemSource` (Contracts).

- [ ] **Step 1:** Run `bun add @livespec/references@workspace:*` in `packages/changes`. Change `tests/repo/changes-entries.test.ts` "runtime dependencies are the four allowed" to "the five allowed", listing contracts, references, store, kysely and valibot. Run `bun test tests/repo/changes-entries.test.ts`. Expect PASS.
- [ ] **Step 2:** Set up the test store in `item-source.test.ts`:
  - Migrate it with the store, changes and references migrations.
  - Attach `createReferencesProjector<ChangesDb & ReferencesTables>([changeItemSource], (db) => db)`.

  Write these tests:
  - `"Started change is indexed with its phase"`: state `phase define`, `open: true`.
  - `"Not started and paused states"`
  - `"Merged change is indexed closed"`: merged and abandoned items have `open: false`.

  Expect FAIL.
- [ ] **Step 3:** Implement `changeItemSource: ItemSource<ChangesDb>`. It reads the change by `event.payload.changeId` with `sqliteChangeRepositories(db)` and returns one upsert. Export it from the root entry. Run `bun test packages/changes` and `bun run typecheck`. Expect PASS.
- [ ] **Step 4:** Attach it in `wire.ts` after `unitItemSource`. Add the composition test `"Change item source feeds the index"`, in the style of "Unit item source feeds the index" (`tests/web/composition/units.test.ts:231`): create `per-ip-cap` through the resolved changes service, and `ReferenceSearch.search(p, "per-ip")` finds kind `change`. Run `bun test tests/web/composition`. Expect PASS.
- [ ] **Step 5:** Commit `feat(changes): index changes as references`.

---

## Task 3: User redirect — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Create: `packages/orchestrator/src/server/redirect.ts`, `packages/orchestrator/src/server/redirect.test.ts`
- Modify: `packages/orchestrator/src/server/orchestrator-service.ts`, `packages/orchestrator/src/server/tools/route-shape.ts`, `packages/orchestrator/src/index.ts`, `packages/orchestrator/src/server/logs.test.ts`

**Interfaces:**
- Consumes:
  - `attachRouting(deps, message, { reason, evidence, mode: "redirect" }, target: string)` and `shapeRouting(deps, message, target, title, key?)`
  - `deps.routing.get` / `redirect`, `deps.chat.isHandedBack` / `markHandedBack`, `deps.shapings.holdsMessage`
  - `submitToConversation(deps, message, attempt, note)`, `routingAttempt(record)`
- Produces: `RedirectTarget`, `OrchestratorService.redirectMessage`, `ANSWER_REDIRECT_REASON` (Contracts).

- [ ] **Step 1:** In `redirect.test.ts`, on the testbed of `testing/testbed.ts`, write one test per scenario of "User redirect", "User redirect to the same target", "User redirect effects" and "User redirect to an answer". Use the names and the exact ids and keys of the spec:
  - Keys and request ids: `chat:p1:msg-3:2`, `chat:p1:msg-10:3`, `redirect:p1:msg-5:2`.
  - `"Stop between the redirect and the mark"`: wrap the testbed's chat store so `markHandedBack` throws once (a test-local wrapper, no testbed change), then redirect again.
  - `"Answer redirect after a restart"`: make the conversation link throw on submit, then `service.start()` submits once.
  - `"Same change changes nothing"`: also check that a message routed `attach` that was once a source of `sh1` is not treated as equal to `shape sh1`.

  Run `bun test packages/orchestrator/src/server/redirect.test.ts`. Expect FAIL.
- [ ] **Step 2:** Add `key?: string` to `shapeRouting`; the default is unchanged. Run `bun test packages/orchestrator`. The existing tests should still PASS.
- [ ] **Step 3:** Implement `redirectMessage(deps, projectId, messageId, target)` in `redirect.ts`, as in design D7:
  1. Check the user message and that it has a routing record.
  2. Compute `attempt = routingAttempt(record)` and `handedBack`.
  3. Equality check: when not handed back, use `sameRouting` semantics (decision equal first), except an unmarked current `reply` with a `reply` target, which completes the mark and submit. When handed back, the only no-op is a `reply` target while `record.current.decision === "reply"` (the answer is pending).
  4. `attach`: call `attachRouting` with `ref:change/<id>@1`. If it returns `record`, use it; otherwise store `routing.redirect`.
  5. `shape`: call `shapeRouting` with `ref:shaping/<id>@1` or the title and key `redirect:<p>:<m>:<attempt>`, then store `routing.redirect({ decision: "shape" })`.
  6. `reply`: store `routing.redirect({ decision: "reply" })`, then `markHandedBack(p, m, routingAttempt(newRecord), clock.now(), ANSWER_REDIRECT_REASON)`, then `submitToConversation(…, ANSWER_REDIRECT_REASON)`.
- [ ] **Step 4:** Add `span("redirect-message", p, …)` to `OrchestratorService`, and export `RedirectTarget`, `ANSWER_REDIRECT_REASON` and the type `ServiceErrorCode` from the root entry. Run `bun test packages/orchestrator`. Expect PASS.
- [ ] **Step 5:** In `logs.test.ts`, add a test that redirecting a message with text `secret plan` writes no log containing it. Expect PASS. Commit `feat(orchestrator): let the user redirect a routed message`.

---

## Task 4: Dialog shell additions — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `apps/web/src/lib/features/dialogs/actions.ts`, `apps/web/src/lib/features/dialogs/components/DialogActions.svelte`, `tests/web/dialogs/actions.test.ts`
- Modify: `apps/web/src/lib/features/dialogs/{domain/stack.ts,hooks/use-dialog-stack.svelte.ts,dialog-kind.ts,components/DialogFrame.svelte,index.ts}`, `apps/web/src/lib/features/dev-fixture/` (fixture kind `fixture-related` with a `Related` panel, registered through `#dev-extensions`), `tests/web/dialogs/stack.test.ts`

**Interfaces:**
- Produces: `openOrReturn`, `DialogStackHook.openOrReturn`, `DialogKind.Related`, `DialogAction` / `registerDialogActions` / `dialogActions` / `visibleActions` (Contracts).

- [ ] **Step 1:** Add `tests/web/dialogs/stack.test.ts` cases:
  - `"Return closes the dialogs above"`: `[A,B,C]`, `A` gives `{kind:"close-above", index:0}`.
  - `"Not in the stack opens on top"`
  - `"top is a no-op"`
  - `"openOrReturn picks the highest match"`: `[chat,x,chat,y]` gives index 2.

  Expect FAIL. Implement. Expect PASS.
- [ ] **Step 2:** Add `openOrReturn(ref)` to the hook: `none` returns, `close-above` calls `closeAbove(index)`, `open` calls `open(ref)`. Run `bun run typecheck`.
- [ ] **Step 3:** Add `tests/web/dialogs/actions.test.ts`: `visibleActions` keeps an action with `needsProject` on a project page and drops it without one ("Chat action in a dialog header", logic part). Registering the same object twice is a no-op, and a different object with the same id throws (like `kinds.ts`). Expect FAIL. Implement `actions.ts`. Expect PASS.
- [ ] **Step 4:** Add optional `Related` to `DialogKind`. `DialogFrame` renders `kind.Related` when present, and renders `DialogActions` after `DialogBreadcrumb` with the project id from `page.params.project`. Add the dev fixture kind `fixture-related`, used by the Playwright check in Task 9. Run `bun run typecheck && bun test tests/web/dialogs`. Expect PASS.
- [ ] **Step 5:** Commit `feat(dialogs): open-or-return, kind related panels and dialog actions`.

---

## Task 5: Shared reference chips — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4
**Difficulty:** Hard
**Blocked by:** Task 1, Task 4

**Files:**
- Create:
  - `apps/web/src/lib/features/references/` with `index.ts`, `domain/{reference-of.ts,dialog-of.ts,forge-url.ts,views.ts,chip-view.ts,text-segments.ts}`, `server/references.service.ts`, `remote/references.remote.ts`, `schemas/references.schema.ts`, `components/{ReferenceChip,RichText,ShapingLabel}.svelte`
  - `tests/web/references/{reference-of,dialog-of,forge-url,chip-view,text-segments,references.service}.test.ts`
- Modify: `apps/web/src/lib/features/specs/components/{RequirementMain,DecisionMain,TextDocMain,TermMain,CapabilityMain}.svelte`, `apps/web/src/lib/features/dev-fixture/server/specs-seed.ts`, `tests/web/specs/` (seed text test)

**Interfaces:**
- Consumes:
  - From Task 1: `ForgePort.listOpenItems`.
  - From dialogs: `dialogKind(kind)`, `getDialogStack()`.
  - From specs: `formatSpecDialogId`.
  - `ReferenceSearch.resolveMany`, `extractChips` / `parseReference`, `ProjectsService.get` (for `ProjectRepo`), `ProjectForgeToken`.
- Produces: `referenceOf`, `dialogOf`, `forgeUrl`, `chipView`, `forgeChipView`, `textSegments`, `RefView`, `ForgeItemView`, `resolveRef`, `resolveForgeItem`, `ReferenceChip`, `RichText`, `ShapingLabel` (Contracts).

- [ ] **Step 1:** Domain tests:
  - `referenceOf`: `spec-requirement` gives `requirement` with the doc id; an unknown kind gives `undefined`.
  - `dialogOf`: covers every row of the D13 table, and gives `undefined` when `has` is false.
  - `forgeUrl`: GitHub and Gitea, for an issue and a PR.

  Implement. Run `bun test tests/web/references`. Expect PASS.
- [ ] **Step 2:** View tests:
  - `chipView`: `"Chip shows title and state"` (marks `changed`), `"Item not in the index"` (stored label plus `not found`), path present, clickable only when mapped.
  - `forgeChipView`: `"Open pull request chip"` (`#30`, `PR`, title, `open`), `"Closed issue chip"` (`#7 Old bug`, `not open`), `"Forge unreachable"` (stored label, `href` kept).
  - `textSegments`: `"Chip in a text"` (no `ref:` in text segments), `"Markup in text is not rendered"` (`<b>x</b>` stays in a text segment), a broken chip stays text, and a label with `]` round-trips.

  Implement. Expect PASS.
- [ ] **Step 3:** `references.service.test.ts`:
  - `resolveRefs` groups by project, makes one `resolveMany` per project, keeps input order, and maps to `RefView`.
  - `resolveForgeItems` makes one `projects.get` and one `listOpenItems` per project. A missing number gives `not-open` with a URL. `"unavailable forge keeps stored labels"`: `unavailable` with a URL.
  - An unknown project gives 404.

  Implement over fakes. Expect PASS.
- [ ] **Step 4:** Write `references.remote.ts` (`resolveRef`, `resolveForgeItem` as `query.batch`, thin, schemas in `schemas/`). The remote builds the references service per request from `ReferenceSearchToken`, `ProjectsToken` and `ProjectForgeToken`: no new token, so Task 5 does not touch `tokens.ts`/`wire.ts`. Write the components: `ReferenceChip` renders `chipView`/`forgeChipView`, opens via the stack hook or an anchor with `target="_blank" rel="noopener noreferrer"`, is a non-button for unclickable chips, and responds to `Tab`/`Enter`. Also write `RichText` (renders `textSegments`, no `{@html}`) and `ShapingLabel`. Run `bun run typecheck && bun run lint`.
- [ ] **Step 5:** Render spec texts through `RichText` in the five spec components. Make `seedSpecs` write requirement texts that hold a requirement chip, a change chip and an issue chip. Add a test in `tests/web/specs/` that the seeded text holds the three chips ("Requirement text shows chips", data part). Run `bun test tests/web/specs`. Expect PASS.
- [ ] **Step 6:** Commit `feat(web): interactive reference chips in dialogs`.

---

## Task 6: Chat domain and server — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4
**Difficulty:** Hard
**Blocked by:** Task 1, Task 2, Task 3

**Files:**
- Create:
  - `apps/web/src/lib/features/chat/domain/{composer.ts,routing-line.ts,related.ts,triggers.ts,views.ts,cards.ts,redirect-options.ts,picker.ts}` and `apps/web/src/lib/features/chat/server/{chat.service.ts,chat-version.ts}`
  - `tests/web/chat/{composer,triggers,routing-line,related,cards,redirect-options,picker,chat.service,chat-version}.test.ts`
- Modify: `apps/web/src/lib/server/composition/{tokens.ts,wire.ts}`, `tests/web/composition/wire.test.ts`

**Interfaces:**
- Consumes:
  - `OrchestratorService.{listMessages,postUserMessage,redirectMessage}` and `RedirectTarget` (Task 3).
  - `RequestsService.listWaiting`, `ChangesService.listChanges`, `ShapingsService.listShapings`.
  - `ReferenceSearch.search`, `ProjectForge.forProject`, `ForgePort.{listOpenItems,searchItems}` (Task 1), `EventBus.subscribe`.
- Produces: `ComposerDraft`, `ChatEntryView`, `ChatPageView`, `RelatedView`, `ChatVersions`, `ChatVersionCounters`, `ChatService`, `changeCardView`, `redirectOptions`, `pickerReducer`, `ChatServiceToken`, `ChatVersionsToken` (Contracts).

- [ ] **Step 1:** Composer tests (`composer.test.ts`):
  - Insert a chip at the cursor, replacing the trigger text.
  - `"Chip removed as a whole"`.
  - `"label escaping round-trips"` with `@[a]b\c](ref:requirement/r1@2)`.
  - `"broken chip stays text"`.
  - Length is counted in code points of the serialized text: 20000 is accepted, 20001 is refused.
  - `"prefill counts as empty"`.
  - `"key kept across retries, renewed on edit"`.

  Trigger tests (`triggers.test.ts`): `@` and `#` at a word start; `a@b` is not a trigger; `"Typed number stays text"`.

  Implement. Run `bun test tests/web/chat`. Expect PASS.
- [ ] **Step 2:** Routing line and related tests:
  - `routing-line.test.ts`: `attach` gives a change arrow; `shape` gives `→ Shaping`; `reply` gives `→ answered`; `command` gives `→ command`; no record gives `routing…`; redirect history gives `redirected` and tooltip entries.
  - `related.test.ts`: distinct items by kind from chips, widgets and change threads, with Shaping threads ignored; includes `"Referenced items are listed once"`.
  - `cards.test.ts`: `"Change card content"` gives `per-ip-cap`, `phase build`, `1 waiting`; an abandoned change gives no status line.
  - `redirect-options.test.ts`: `"Current routing is disabled"` for `shape`.
  - `picker.test.ts`: `Enter` with the picker open chooses; `Escape` closes.

  Implement. Expect PASS.
- [ ] **Step 3:** `chat.service.test.ts` over in-memory fakes (`@livespec/orchestrator/testing`, requests, changes and Shapings fakes, `InMemoryForge`):
  - `messages` uses limit 30 and makes one `listMessages`.
  - `related` makes one call per service for 1 and 20 changes; its `changes` map includes closed changes; `running` excludes merged ones.
  - `send` passes the key.
  - `redirect` maps refusals.
  - `searchForge`: digits filter `listOpenItems`, text calls `searchItems`, and `"searchForge unavailable"` gives `not-connected`.

  Implement. Expect PASS.
- [ ] **Step 4:** `chat-version.test.ts`:
  - `latest` moves on `chat.message-posted` of the project.
  - `routing` moves on `message.routed`.
  - `items` moves on `change.started`, `change.merged`, `request.opened`, `shaping.opened` and `units.changed`.
  - Other projects' events are ignored.
  - `watch` stops after abort and the subscription is removed (`"Live stream stops on disconnect"`, server part).

  Implement `createChatVersionCounters(bus)`. Expect PASS.
- [ ] **Step 5:** Bind `ChatServiceToken` (wrapped by `decorateChatService` when given) and `ChatVersionsToken` (app singleton, disposed with the container). Add the `wire.test.ts` case `"Chat services resolve"` and check that the subscription is released on dispose. Run `bun test tests/web/composition`. Expect PASS. Commit `feat(chat): chat domain, service and live versions`.

---

## Task 7: Chat remote functions and UI — implements 7

**Covers:** 7.1, 7.2, 7.3, 7.4, 7.5, 7.6
**Difficulty:** Very Hard
**Blocked by:** Task 4, Task 5, Task 6

**Files:**
- Create:
  - `apps/web/src/lib/features/chat/` with `index.ts`, `kinds.ts`, `actions.ts`, `schemas/chat.schema.ts`, `remote/chat.remote.ts`, `server/chat-item-source.ts`, `hooks/{use-chat,use-composer,use-chat-scroll}.svelte.ts`, `components/{ChatMain,ChatRelated,MessageItem,RoutingLine,RedirectMenu,Composer,MentionPicker}.svelte`, `components/widgets/{ChangeCard,RequestCard,ForgeCard}.svelte`
  - `tests/web/chat/{chat.schema,chat-item-source}.test.ts`
- Modify: `apps/web/src/routes/dialog-kinds.ts`, `apps/web/src/routes/projects/[project]/+layout.svelte`, `apps/web/src/lib/features/board/components/BoardList.svelte`, `apps/web/src/lib/server/composition/compose.ts` (chat dialog item source in the item sources map)

**Interfaces:**
- Consumes:
  - From Task 4: `openOrReturn`, `registerDialogActions`, `Related`.
  - From Task 5: `ReferenceChip`, `RichText`, `ShapingLabel`, `referenceOf`, `resolveRef`, `resolveForgeItem`.
  - From Task 6: `ChatService`, `ChatVersionCounters`, the domain functions.
  - `useDialogDraft`, `getShortcuts().bind("global", "mod+j", fn)`.
- Produces: the dialog kind `chat`, the chat remote functions (Contracts), and the `Chat` entry points.

- [ ] **Step 1:** `chat.schema.test.ts`:
  - Send: blank text gives issue `text`; 20001 code points gives issue `text`; the key is required.
  - Redirect: title of 1–120 characters.
  - Search text: ≤ 200 characters.

  Implement the schemas. Expect PASS.
- [ ] **Step 2:** Write `chat.remote.ts`, thin over `ChatService`:
  - `getMessages`.
  - `watchChat`: app scope; read the abort signal before the first await.
  - `getRelated`, `searchRefs`, `searchForge`.
  - `sendMessage`: `invalid(issue.text(...))` on `invalid-message`, then `void getMessages({projectId}).refresh()` and `await requested(watchChat, LIVE_LIMIT).reconnectAll()`.
  - `redirectMessage`: `await requested(getMessages, PAGES_LIMIT).refreshAll()` and a `watchChat` reconnect.
  - Errors are `error(404 \| 409, message)`.

  Run `bun run typecheck`.
- [ ] **Step 3:** `chat-item-source.test.ts`: an unknown project gives `null`, and a known one gives title `Chat` with version `"chat"`. `watch` never fires. Implement it, then register the kind `chat` (`Main: ChatMain`, `Related: ChatRelated`) in `kinds.ts` and `dialog-kinds.ts`. Expect PASS.
- [ ] **Step 4:** Hooks:
  - `use-chat`: pages via `cursor`. `latest` and `routing` refresh `getMessages`. `items` refreshes `getRelated` and the `resolveRef` instances. Forge instances are never refreshed.
  - `use-composer`: the draft via `useDialogDraft("chat:<p>", composerDraftSchema)`. The prefill uses `referenceOf(dialog below)` only when empty and is not saved until edited. `"draft not saved"` shows on a refused save. Pickers through `searchRefs`/`searchForge` and `pickerReducer`. Send with `.updates(...)`.
  - `use-chat-scroll`: a module-level `Map<projectId, anchorMessageId>` and `New messages`.
- [ ] **Step 5:** Components:
  - `ChatMain`: reversed pages, load older at the top, change thread chips and Shaping thread labels, `Reply` with cancel.
  - `MessageItem`.
  - `RoutingLine` with its tooltip.
  - `RedirectMenu`: driven by `redirectOptions`, `withOverride`, rollback with the reason. The change search uses `searchRefs` with `chg:`, filtered to changes that are not closed via `RelatedView.changes`.
  - `Composer` and `MentionPicker`: `Enter` sends, `Shift+Enter` adds a line, plus the error copy.
  - Cards: `ChangeCard` uses `changeCardView`, `RequestCard` reads `resolveRef`, `ForgeCard` reads `resolveForgeItem`. Other kinds render as a `ReferenceChip`.
  - `ChatRelated`: three groups, each showing `None` when empty.
- [ ] **Step 6:** Entry points, all through `openOrReturn({ kind: "chat", id: projectId })`:
  - A `Chat` button in `BoardList.svelte`.
  - `registerDialogActions([{ id: "chat", label: "Chat", needsProject: true, run }])` in `features/chat/actions.ts`, imported by `dialog-kinds.ts`.
  - `mod+j` bound in the project layout inside an `$effect` that returns the unbind.
- [ ] **Step 7:** Export `features/chat/index.ts`. Run `bun run typecheck && bun run lint && bun test tests/web`. Expect clean. Commit `feat(chat): project chat dialog`.

---

## Task 8: Dev fixture and seeds — implements 8

**Covers:** 8.1, 8.2, 8.3
**Difficulty:** Normal
**Blocked by:** Task 2, Task 6, Task 7

**Files:**
- Create: `apps/web/src/lib/features/dev-fixture/server/chat-seed.ts`, `tests/web/dev-fixture/chat-seed.test.ts`
- Modify:
  - Dev fixture: `apps/web/src/lib/features/dev-fixture/{remote/fixture.remote.ts,server/handles.ts,server/fixture-reset.ts,server/forge-fixture.ts,server/fixture-counters.ts,server/dev-adapters.ts}` (or the file that builds `devFixtureAdapters`).
  - Repository tests: `tests/repo/fixtures/journeys/good-seed-chat/`, `tests/repo/journeys.test.ts`.
  - Composition: `apps/web/src/lib/server/composition/{compose.ts,wire.ts}` (the `decorateChatService` and `decorateReferenceSearch` seams).
  - Test support: `tests/journeys/support/seed.ts`, `tests/e2e/support/fixture.ts`, `tests/repo/journeys-check.ts`.

**Interfaces:**
- Consumes:
  - Orchestrator: `OrchestratorService.postUserMessage` / `postOrchestratorMessage`.
  - Routing: `RoutingLog.record` / `redirect`. An `already-routed` answer for a thread reply the application routed is accepted.
  - Services: `ChangesService`, `RequestsService`, `ShapingsService`.
  - Forge: the forge fixture's `forgeOf(ref)` with `InMemoryForge.seedItem`.
- Produces: fixture `seedChat`, the live commands, and the `AppAdapters`/`UiAdapters` decorator seams (Contracts).

- [ ] **Step 1:** Add `decorateChatService` and `decorateReferenceSearch` to `AppAdapters` and `UiAdapters`, and pass them on in `composeApp`. Add a test in `tests/web/composition/compose.test.ts` that a given decorator wraps the resolved service. Expect PASS.
- [ ] **Step 2:** `chat-seed.test.ts`, run over in-memory deps. Seed:
  - two changes: one started in `build`, one abandoned;
  - one waiting request and one open Shaping;
  - forge items 12 (issue) and 30 (PR, merged);
  - five messages: routed, redirected, unrouted, a thread reply, and one with widgets.

  Expect the returned ids, `listMessages` routing equal to the seed, and placeholders turned into chips. With `forge: "unavailable"` the project forge answers `unavailable`.

  Implement `seedChat`:
  - Create the project with `connection` set to a fixture account ref (`github:github.com:chat-fixture`), not `conn-1`.
  - Add that account and connection through an add-only path of the forge fixture (new `addAccount`, which does not clear other seeds as `seedAccounts` does).
  - Run the scope check and `ConnectionsView.connect`, as `seedConnection` does, then `addRepositories` for the project's repo.
  - Place the items with `seedItem`.
  - With `forge: "unavailable"`, keep `conn-1`, so the production project forge answers `unavailable`.

  Expect PASS.
- [ ] **Step 3:** In `fixture.remote.ts`, add the commands `seedChat`, `chatPost`, `chatRoute`, `chatAnswerRequest`, `chatOpenRequest`, `chatMergeChange` and `chatCalls`. `chatCalls` reads counters installed through the decorators and the forge fixture's counters. Extend `resetFixture` to clear chat messages, routing records and seeded forge items.
- [ ] **Step 4:** Add the `seedChat` helper to `tests/journeys/support/seed.ts`, the live helpers to `tests/e2e/support/fixture.ts`, and `seedChat` to `SEED_ALLOWED`. Add the repository fixture `tests/repo/fixtures/journeys/good-seed-chat/` and a case in `tests/repo/journeys.test.ts`, in the style of `good-seed-waiting`, for "Chat is seeded through the fixture". `chatCalls().forgeLists` comes from a counting wrapper around the fixture's `forgeOf`, with a new `forgeLists` field in `fixture-counters.ts`. Run `bun test tests/repo tests/web/dev-fixture`. Expect PASS.
- [ ] **Step 5:** Commit `feat(dev-fixture): seed chats and forge items`.

---

## Task 9: Playwright technical checks — implements 9

**Covers:** 9.1, 9.2, 9.3, 9.4
**Difficulty:** Normal
**Blocked by:** Task 7, Task 8

**Files:**
- Create: `tests/e2e/chat-request-count.e2e.ts`, `tests/e2e/chat-live.e2e.ts`, `tests/e2e/chat-remote.e2e.ts`, `tests/e2e/reference-chips.e2e.ts`

- [ ] **Step 1:** `chat-request-count.e2e.ts`, `"One and thirty messages"`: seed 1 message, then 30 messages holding 40 chips of 4 kinds, 10 widgets and 5 forge chips. The `/_app/remote` request counts and the `chatCalls()` deltas are equal for both.
- [ ] **Step 2:** `chat-live.e2e.ts`: open the chat, trigger changes through fixture commands, and assert without a reload.
  - Messages: `"New message arrives live"`, `"New messages control"`, `"New message raises no banner"`.
  - Updates: `"Widget updates live"`, `"Routing arrives live"`, `"Waiting list updates live"`.
  - `"Refused redirect"`: open the menu, call `chatMergeChange`, choose the change, then expect a rollback and `change closed`.
  - Live stream: `"Live stream yields versions only"` (stream payload), `"Live stream stops on disconnect"` (after the page closes, `chatCalls().versions` stops growing).
  - Forge: `"Change event does not read the forge"`, `"New forge chip is resolved once"`.
- [ ] **Step 3:** `chat-remote.e2e.ts`:
  - `"Send refreshes in the same request"`
  - `"Redirect refreshes in the same request"`
  - `"Unknown project is refused"`: 404.
  - `"Retry stores one message"`: the same key is sent twice.
  - `"Edited text after a failed send"`: the first send fails by aborting the request.
  - An idle `watchChat` stays open on the compiled binary, following the idle check in `tests/e2e/live.e2e.ts`.
- [ ] **Step 4:** `reference-chips.e2e.ts`, on a seeded spec dialog and chat:
  - `"Chips resolve in one batch"`: 1 versus 25 chips gives one `resolveRef` request and one `resolveMany`.
  - `"Markup in text is not rendered"`
  - The rendered chip states of `"Chip shows title and state"`, `"Item not in the index"`, `"Open pull request chip"`, `"Closed issue chip"` and `"Forge unreachable"`.
  - `"Kind with its own related panel"`: the `fixture-related` kind.
- [ ] **Step 5:** Run `bun run test:e2e -- chat reference-chips`. Expect PASS. Commit `test(e2e): chat and reference chip technical checks`.

---

## Task 10: User journeys — implements 10

**Covers:** 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7
**Difficulty:** Hard
**Blocked by:** Task 7, Task 8

**Files:**
- Create: `tests/journeys/{chat-open,chat-compose,chat-read,chat-redirect,reference-chips}.journey.ts`, `.e2e/cache/` entries
- Modify: `openspec/changes/ui-chat/apply.md` (the matrix, written during apply)

- [ ] **Step 1:** Write the journeys of tasks 10.1–10.5, one `test` per scenario:
  - Title each one `<Requirement> / <Scenario>`, using the delta spec names.
  - Seed in `beforeEach` through `seedChat`/`seedSpecs` only.
  - Perform actions through `agent.act` and check them through `expect` on the screen.
  - In forge-link journeys, assert the anchor's `href` and `rel`, not the forge page.
- [ ] **Step 2:** Run `bun test tests/repo`. Expect PASS: every title names an active-change scenario, with no duplicates.
- [ ] **Step 3:** Record with `bun run test:journeys --workers 1`, with the model env exported in the shell. Then run `bun run test:journeys:replay`. Expect PASS. Commit `.e2e/cache/` with the journeys: `test(journeys): chat and reference chip journeys`.
- [ ] **Step 4:** Write the scenario ↔ journey matrix into `apply.md`, then run `bun run check`. Expect PASS.

---

## Task 11: Post-review polish — implements 11

**Covers:** 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8
**Difficulty:** Hard
**Blocked by:** Task 10

**Files:** `apps/web/src/lib/features/chat/{server/chat-item-source.ts,server/chat.service.ts,server/chat-views.ts,hooks/*,components/ChatRelated.svelte,components/MentionPicker.svelte,domain/*}`, `apps/web/src/lib/features/references/components/ReferenceChip.svelte`, the shared status-line module (moved out of `features/board/domain`), `packages/forge/src/{github,gitea}/mapping.ts`, `packages/orchestrator/src/server/redirect.test.ts`, `tests/web/dev-fixture/fixture-modes.test.ts`, `tests/web/chat/*`, `tests/e2e/{chat-live,chat-remote,reference-chips}.e2e.ts`, `tests/journeys/{chat-compose,reference-chips}.journey.ts`, `.e2e/cache/`, `openspec/changes/ui-chat/apply.md`

- [ ] **Step 1:** 11.1–11.4 product changes, TDD, each with its scenario test (pure tests in `tests/web/`, rendered behaviour in Playwright).
- [ ] **Step 2:** 11.5–11.7 refactors and test gaps; whole `bun test` stays green after each.
- [ ] **Step 3:** 11.8 journeys, record, `bun run test:journeys:replay`, `bun run test:e2e`, `bun run check`; commit.

---

## Scenario → test

**ui-chat**
- Chat opens from the board → journey `Chat dialog / Chat opens from the board`
- New message raises no banner → `chat-live.e2e.ts`
- Chat of an unknown project → journey `Chat dialog / Chat of an unknown project`
- Chat opens over a dialog → journey `Opening the chat / Chat opens over a dialog`
- Opening the chat returns to it → journey `Opening the chat / Opening the chat returns to it`
- Shortcut in the composer → journey `Opening the chat / Shortcut in the composer`
- Prefilled chip → journey `Composer prefilled from the dialog below / Prefilled chip`
- Draft is kept → journey `Composer prefilled from the dialog below / Draft is kept`
- Untouched prefill is replaced → journey `Composer prefilled from the dialog below / Untouched prefill is replaced`
- Draft survives closing → journey `Chat state is kept / Draft survives closing`
- Scroll position survives closing → journey `Chat state is kept / Scroll position survives closing`
- Older messages load on scroll → journey `Conversation / Older messages load on scroll`
- New message arrives live → `chat-live.e2e.ts`
- New messages control → `chat-live.e2e.ts`
- Reply goes to the thread → journey `Threads / Reply goes to the thread`
- Send a message → journey `Sending a message / Send a message`
- Blank message is refused → journey `Sending a message / Blank message is refused`
- Too long message is refused → journey `Sending a message / Too long message is refused`
- Retry stores one message → `chat-remote.e2e.ts`
- Edited text after a failed send → `chat-remote.e2e.ts`
- Choose a request → journey `Livespec references in the composer / Choose a request`
- Kind prefix → journey `Livespec references in the composer / Kind prefix`
- Escape closes the picker only → journey `Livespec references in the composer / Escape closes the picker only`
- Chip removed as a whole → journey `Livespec references in the composer / Chip removed as a whole`
- Issues and pull requests together → journey `Forge references in the composer / Issues and pull requests together`
- Choose a pull request → journey `Forge references in the composer / Choose a pull request`
- Typed number stays text → journey `Forge references in the composer / Typed number stays text`
- No forge connection → journey `Forge references in the composer / No forge connection`
- Widget shows the current state → journey `Widgets / Widget shows the current state`
- Widget updates live → `chat-live.e2e.ts`
- Widget of an abandoned change → journey `Widgets / Widget of an abandoned change`
- Change card content → journey `Widget cards / Change card content`; `tests/web/chat/cards.test.ts`
- Attached message → journey `Routing line / Attached message`
- Command routing → journey `Routing line / Command routing`
- Redirected routing → journey `Routing line / Redirected routing`
- Not routed yet → journey `Routing line / Not routed yet`
- Routing arrives live → `chat-live.e2e.ts`
- Redirect to a change → journey `Redirect a message / Redirect to a change`
- Redirect to a new Shaping → journey `Redirect a message / Redirect to a new Shaping`
- Redirect to an open Shaping → journey `Redirect a message / Redirect to an open Shaping`
- Just answer → journey `Redirect a message / Just answer`
- Current routing is disabled → journey `Redirect a message / Current routing is disabled`
- Refused redirect → `chat-live.e2e.ts`
- Waiting request is listed → journey `Related panel / Waiting request is listed`
- Running now → journey `Related panel / Running now`
- Empty groups → journey `Related panel / Empty groups`
- Referenced items are listed once → journey `Related panel / Referenced items are listed once`; `tests/web/chat/related.test.ts`
- Waiting list updates live → `chat-live.e2e.ts`
- Unknown project is refused → `chat-remote.e2e.ts`
- Live stream yields versions only → `chat-live.e2e.ts`
- Live stream stops on disconnect → `chat-live.e2e.ts`; `tests/web/chat/chat-version.test.ts`
- Send refreshes in the same request → `chat-remote.e2e.ts`
- Redirect refreshes in the same request → `chat-remote.e2e.ts`
- Change event does not read the forge → `chat-live.e2e.ts`
- New forge chip is resolved once → `chat-live.e2e.ts`
- One and thirty messages → `chat-request-count.e2e.ts`
- Project removed while the chat is open → `tests/web/chat/chat-item-source.test.ts`; `chat-live.e2e.ts`
- Forge read fails → journey `Forge picker failures / Forge read fails`; `tests/web/chat/chat.service.test.ts`
- Messages unavailable → `chat-live.e2e.ts`

**ui-shell-dialogs**
- Unknown kind, Missing item, Development fixture kind → existing dialog tests (unchanged)
- Kind with its own related panel → `reference-chips.e2e.ts` (fixture `Related` kind)
- Return closes the dialogs above, Not in the stack opens on top → `tests/web/dialogs/stack.test.ts`
- Chat action in a dialog header → journey `Dialog actions / Chat action in a dialog header`; `tests/web/dialogs/actions.test.ts`
- Chip in a text → journey `Interactive references / Chip in a text`; `tests/web/references/text-segments.test.ts`
- Chip opens the item → journey `Interactive references / Chip opens the item`
- Forge chip opens the forge → journey `Interactive references / Forge chip opens the forge`
- Markup in text is not rendered → `tests/web/references/text-segments.test.ts`; `reference-chips.e2e.ts`
- Chip shows title and state, Item not in the index → `tests/web/references/chip-view.test.ts`; `reference-chips.e2e.ts`
- Open pull request chip, Closed issue chip, Forge unreachable → `tests/web/references/chip-view.test.ts`, `tests/web/references/references.service.test.ts`; `reference-chips.e2e.ts`
- Chips resolve in one batch → `reference-chips.e2e.ts`
- Unresolved forge chip label on focus → journey `Forge chip without a link / Unresolved forge chip label on focus`; `reference-chips.e2e.ts`

**orchestrator**
- Message without routing is refused, Orchestrator message is refused, Same change changes nothing, Handed-back message back to its change, Replayed redirect to a new Shaping, Redirect a reply to a started change, Redirect to a change not started, Redirect to a new Shaping, Redirect to an open Shaping, Closed change is refused, Unknown targets are refused, Redirect to reply, Thread message redirected to reply, Replayed answer redirect, Stop between the redirect and the mark, Answer redirect after a restart → `packages/orchestrator/src/server/redirect.test.ts`

**domain-contracts**
- Baseline, unchanged: Created issue reads back, Labels are added and removed, Search finds an issue by its title, Open issues are listed, Closed issue leaves the open list, Reachable repositories include the fixture → existing `ForgePort` contract suite `packages/contracts/src/testing/forge.ts` (unchanged)
- Open issues and pull requests are listed together, Search finds a pull request by its title → contract suite (`packages/contracts/src/testing/forge.ts`) on the fake, GitHub and Gitea

**forge-github**
- Baseline, unchanged: Open issues span pages, Pull requests are dropped from the list, Search is one request, Pull request read as issue → existing GitHub adapter tests in `packages/forge/src/github/` (unchanged)
- Open items keep pull requests, Merged pull request state, Items search covers both kinds → `packages/forge/src/github/forge.test.ts`

**forge-gitea**
- Baseline, unchanged: Pull requests are dropped from the list, Search is one request, Pull request read as issue → existing Gitea adapter tests in `packages/forge/src/gitea/` (unchanged)
- Open items keep pull requests, Merged pull request state, Items search is one request → `packages/forge/src/gitea/forge-issues.test.ts`

**change-lifecycle**
- Entries resolve → `tests/repo/changes-entries.test.ts` (five dependencies)
- Started change is indexed with its phase, Not started and paused states, Merged change is indexed closed → `packages/changes/src/server/item-source.test.ts`

**composition-root**
- Baseline, unchanged: Container from AppConfig, Default attention source reports nothing, Attention source counts waiting requests, Desktop notifications off binds a silent notifier, Desktop notification service stops on dispose, App settings default from the home directory, Settings reach the adapters, Store is closed last, Container from fakes, Wired item sources feed the index, Input queue from fakes, Tea config path reaches the forge services, No DSN binds the no-op tracer, DSN binds the Sentry adapters, Durable docs service uses the app store, Model pools service uses the app store and limits, Data directory from before the mcp migrations, Data directory from before the dialogs migrations, Data directory from before the mcplibrary migrations, Shared read tools are registered, Unwired status reader answers unavailable, Default project forge reads the connected project's issue, Unwired project forge answers unavailable, Default project forge carries the Shaping effects, Usage from fakes, Retention sweep stops on dispose, Skill library service uses the app store and data dir, MCP library service reads variables from the process environment, Bundled pack is installed and resolvable, Pack switch guard is wired, Data directory from before the packs migrations, Started change holds the project's pack, Data directory from before the changes migrations, Data directory from before the sessions migrations, Started change gets a main session, Recovery waits for the origin, Data directory from before the requests migrations, Approved Define gate lets a change leave define, Open request shows waiting for you, Answer reaches the asker and clears the draft, Abandoning a change withdraws its requests, Iteration cap raises a stored Stuck request, Disposal keeps sessions resumable, Data directory from before the shapings migrations, Open Shaping holds the project's pack, Approved Shaping reaches the forge through the outbox, Failed forge effects are retried at the next start, Effects dispatcher stops on dispose, Data directory from before the units migrations, Unit exit check is bound, Units exit check can be replaced, Unit item source feeds the index, Leaving plan locks the plan → existing composition tests in `tests/web/composition/` (unchanged; re-run by `bun run check`)
- Change item source feeds the index → `tests/web/composition/` (Task 2)
- Chat services resolve → `tests/web/composition/wire.test.ts` (Task 6)

**ui-specs-view**
- Capability opens its dialog, Constraints opens its dialog → existing journeys
- Requirement text shows chips → journey `Item dialog content / Requirement text shows chips`; `tests/web/specs/` seed text test

**ui-board**
- Board offers Chat → journey `Chat from the board / Board offers Chat`

**user-journeys**
- Seed does not operate the UI, Usage is seeded through the fixture, Settings data is seeded through the fixture, Waiting requests are seeded through the fixture → existing repository tests
- Chat is seeded through the fixture → `tests/repo/journeys.test.ts` with fixture `good-seed-chat`; the chat journeys' hooks
