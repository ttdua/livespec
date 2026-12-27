# Request Frame Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Ship the `request` dialog: one frame that shows and answers every request kind, with the Question complete.

**Architecture:** `features/requests` builds one view model per request with pure functions over `RequestsService.get`, exposed through two queries and two forms. The dialog shell learns to tell item changes from panel changes and own commands from foreign ones. Kinds register a main view; the frame owns everything else.

**Tech Stack:** Bun, TypeScript, SvelteKit 3.6.0 remote functions, Svelte 5, Valibot, `bun test`, e2e Army.

## Global Constraints

- Bun only; no new dependency. Skills: `coding-standards`, `ddd-standards`, `svelte-coding-standards`; `test-from-spec`, `e2e-army-testing`, `e2e-army-browser` for journeys. TDD: failing test first.
- Production code has no comments except doc comments that state the contract for the caller.
- Tests never live under `src/`: `packages/<name>/tests/`, `tests/web/<feature>/`, `tests/e2e/*.check.ts`, `tests/journeys/`.
- `domain/` modules are pure and client-safe. `*.remote.ts` exports only remote functions; every argument has a Valibot schema. This change adds no `query.live`.
- Only `remote/` and `server/` folders and the composition root import `@livespec/requests/user` (`tests/repo/requests-guard.test.ts`).
- Browser tests: every user action is an `agent.act` followed by an `expect`; a native call needs an entry in `tests/repo/native-actions.json`. Waits are on states or events, never a fixed sleep.
- Texts of requests render as plain text with chips (`RichText`), never `{@html}`. Logs and events hold ids and codes only.
- A lint suppression in production code needs an owner-approved entry in `lint/exceptions.json`; ask first.
- Limits: discussion message 20000 characters; draft 64 KiB (shell).
- Copy: `Blocking`, `Not blocking`, `Why now`, `Evidence`, `Agent briefing`, `Advice from the agent, not a decision`, `unsupported`, `Discussion`, `Messages do not answer the request`, `Send message`, `recommended`, `Needs notes`, `Write my own answer`, `Answer later`, `Request changes`, `Notes`, `Submit answer`, `Earlier rounds`, `Waiting for a revision`, `The draft is not saved`, `This request has no view of its own yet. Check the evidence before you answer.`
- Refusal copy: `Choose an answer.` · `Write your answer.` · `This answer needs notes.` · `Say what should change.` · `Write a message first.` · `The message is too long.` · `The content changed since you read it. Reload to see it.` · `This answer is no longer offered. Reload to see the new options.` · `This request is already closed.` · `This request waits for a revision.` · `Review findings are still open.` · `No agent can revise this request.` · `Your answer was not sent. Try again.` · `Your message was not sent. Try again.` A `shaping-refused` shows the domain's own message.
- Related groups, in order: `Spec`, `Work`, `Code`, `Review`, `Origin`, `History`; empty reads `None`.

## Review Focus

- **The user types into the form while the stored draft is still loading.** The form is not shown before the draft settled, so stored notes are never overwritten. Owner: Task 9 (`requests-answer.check.ts` "Form waits for the draft").
- **Two request dialogs in one stack, of different requests or of the same one.** Different requests never show each other's input. The same request shares one draft, where the last edit wins, and nothing throws. Owner: Task 9 (`requests-answer.check.ts` "Two requests keep their own input", "Same request twice in the stack").
- **Double click on Submit.** One answer is sent; the second click does nothing. Owner: Task 9 (`requests-answer.check.ts` "Second submit while sending is ignored").
- **Right after Reload the item is new but the view is still old.** Submit stays disabled until the view has the item's version. Owner: Task 4 (`answer-state.test.ts` "blocked while the view lags the item").
- **An agent names its options `changes` or `option:x`.** The choice stays an option and never becomes Request changes. Owner: Task 4 (`choice.test.ts`).

---

## Contracts

`Reference` is the type of `@livespec/references`. Paths are under `apps/web/src/lib/` unless a package is named.

| Name | new / modified | Shape | public |
|---|---|---|---|
| Event `request.message-posted` | new | `{ readonly requestId: RequestId; readonly author: "user" \| "agent" }`, last in the catalog | yes (`@livespec/contracts`) |
| `showsStale` | new | `showsStale(s: { rendered: string \| undefined; latest: string \| null \| undefined; covered: boolean; shown: boolean }): boolean` = item parts differ and (not covered or already shown) | no |
| `panelVersion` | new | `panelVersion(version: string \| null \| undefined): string \| undefined`, the part after the mark | no |
| `MainPanelProps` | modified | gains `top: boolean`: the dialog is the top one | no |
| `FixtureSource` | modified | gains `bumpPanel(id: string): void`; fixture commands `bumpFixturePanel(id)`, `touchFixture(id)` (bumps, refreshes `getItem`, reconnects) and `pingFixture()` (changes nothing; deviation: called without `.updates(...)`, so the open stream still delivers changes while the command is held, which the check needs) | no |
| `REQUEST_KIND_LABELS` | new (moved) | `Readonly<Record<RequestKind, string>>` in `shared/domain/request-kind-label.ts` | no |
| `ShownReference` | new | `Readonly<{ reference: Reference; label: string; trackVersion: boolean }>` | no |
| `OptionView` | new | `Readonly<{ id: string; label: string; consequence: string; recommended: boolean; requiresNotes: boolean }>` | no |
| `AnswerMode` | new | `{ kind: "form"; options: readonly OptionView[]; ownAnswer: boolean; requestChanges: boolean; later: boolean } \| { kind: "awaiting"; notes: string } \| { kind: "closed"; outcome: RequestOutcome }` | no |
| `RequestOutcome` | new | `{ kind: "answered"; text: string; notes: string; at: string } \| { kind: "withdrawn"; reason: string; at: string } \| { kind: "changes-requested"; notes: string; at: string }` | no |
| `RoundOutcome` | new | `Readonly<{ kind: "answered" \| "changes-requested" \| "withdrawn"; notes: string }>` | no |
| `EarlierRound` | new (deviation: `evidence` also takes a session, which has no chip) | `Readonly<{ round: number; ask: string; whyNow: string; evidence: readonly (ShownReference \| { sessionId: string })[]; options: readonly OptionView[]; outcome: RoundOutcome }>` | no |
| `RequestGroup` | new | `Readonly<{ id: "spec" \| "work" \| "code" \| "review" \| "origin" \| "history"; label: string; items: readonly RequestGroupItem[] }>`; `RequestGroupItem` = `{ kind: "reference" } & ShownReference \| { kind: "session"; id: string } \| { kind: "round"; round: number; outcome: string }` | no |
| `RequestDialogView` | new, `version` without a panel part | `Readonly<{ id: string; projectId: string; kind: RequestKind; version: string; contentVersion: string; header: RequestHeader; ask: string; whyNow: string; evidence: readonly (ShownReference \| { sessionId: string })[]; claims: readonly { text: string; supported: boolean; evidence: readonly (ShownReference \| { sessionId: string })[] }[]; onLater: string; answer: AnswerMode; earlier: readonly EarlierRound[]; groups: readonly RequestGroup[] }>` | no |
| `RequestHeader` | new | `Readonly<{ subject: ShownReference; phase?: string; unit?: ShownReference; attempt?: number; sessionId?: string; openedAt: string; blocking: boolean }>` | no |
| `DiscussionView` | new | `Readonly<{ version: string; messages: readonly { seq: number; author: "you" \| "agent"; text: string; at: string }[] }>`; `version` is the message count; whether the message box shows comes from the view's `answer.kind` | no |
| `AnswerDraft` | new | `Readonly<{ choice: string \| null; ownAnswer: string; notes: string; comments: readonly { target: string; text: string }[] }>` with `answerDraftSchema` | no |
| `Choice` | new | `{ kind: "option"; id: string } \| { kind: "own" } \| { kind: "changes" }`; `formatChoice(c): string`, `parseChoice(raw: string): Choice \| undefined`; encoded `option:<id>`, `own`, `changes` | no |
| `AnswerFormData` | new | `answerFormSchema`: `{ id; choice; ownAnswer; notes; contentVersion: string; comments?: { target; text }[] }`; `answerPreflightSchema(mode: Extract<AnswerMode, { kind: "form" }>)` adds the checks of the mode | no |
| `DiscussionFormData` | new | `discussionFormSchema`: `{ id: string; text: string }`, blank and over 20000 refused | no |
| `answerRefusal` | new | `answerRefusal(error: { code: RequestErrorCode; message: string }, choice: Choice): { path: "choice" \| "ownAnswer" \| "notes" \| "contentVersion" \| undefined; message: string }` | no |
| `RequestViewsService` | new | `{ view(id: RequestId): Promise<RequestDialogView \| undefined>; item(id: RequestId): Promise<ItemView \| null>; version(id: RequestId): Promise<string \| null>; discussion(id: RequestId): Promise<DiscussionView \| undefined>; answer(data: AnswerFormData): Async<{ projectId: string }, RequestErrorCode>; discuss(data: DiscussionFormData): Async<void, RequestErrorCode> }` (deviation: the commands do not read the request again, because a failed read after the commit would report a stored answer or message as not sent) | no |
| Remote functions | new | `getRequest = query(requestIdSchema)`, `getDiscussion = query(requestIdSchema)`, `answerRequest = form(answerFormSchema)`, `sendDiscussion = form(discussionFormSchema)` | no |
| `RequestViewProps` | new | `{ view: RequestDialogView; draft: AnswerDraftHook; stale: boolean }` | yes, for #53, #54, #55, #250 (`features/requests/index.ts`) |
| `AnswerDraftHook` | new | `interface { readonly value: AnswerDraft; readonly saveFailed: boolean; choose(choice: string): void; setOwnAnswer(text: string): void; setNotes(text: string): void; setComments(comments: AnswerDraft["comments"]): void; clear(): Promise<void> }` | yes, same |
| `RequestKindView` | new | `{ readonly kind: RequestKind; readonly Main?: Component<RequestViewProps> }`; `registerRequestViews(list: readonly RequestKindView[]): void` throws on a second, different entry; `requestView(kind): RequestKindView \| undefined` | yes, same |
| `requestKind` | new | `DialogKind` `{ kind: "request", groups: [], Main: RequestMain, Related: RequestRelated, fill: true }` | no |
| `RequestViewsToken` | new | `token<RequestViewsService>("RequestViews")` | no |
| `seedRequest` / `driveRequest` | new (dev fixture) | Task 8 | no |
| Added during apply (deviations, internal) | new | `requests/domain`: `ShownEvidence`, `AnswerChoice`, `AnswerField`, `answerChoices`, `answerDraftKey`, `shownDraft`, `submittedAnswerRefusal`, `messageRefusal`, `refusalTarget`, `submitWithStack`, `relatedRows`, `liveItem`, `outcomeLabel`, `correctedIssues`, `sessionDialog`; `isAnswerOutdated` in place of `isAnswerBlocked`, because the submit lock covers sending. Hooks: `useRequestReads`, `useSubmitLock`, `usePreflightIssues`, `useRefusalFocus`, `useOutcomeFocus`. `dialogs/domain`: `createWriteQueue`, `editAfterSave`. `LiveChip` gains `trackVersion` and also follows issues and pull requests. `references/domain`: `createOncePerFlush`; `useChipRefresh` reads data the page already held at the mount | no |
| Composition seams (deviation, internal) | new | `decorateWaitingRequests`, `decorateAttention` in `NotificationAdapters`; `UiAdapters.attention` removed; `createFixtureWaiting().decorate` in place of `createFixtureWaiting(stored?)`: the fixture must not resolve the app scope while it is composed | no |

---

## Task 1: Discussion event — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/events/catalog.ts`, `packages/requests/src/domain/thread.ts`, `packages/orchestrator/src/server/event-routing.ts`, `packages/usage/src/store/facts-projector.ts`
- Test: `packages/contracts/tests/events/catalog.test.ts`, `packages/requests/tests/domain/thread.test.ts`, `packages/requests/tests/user/answers.test.ts`, `packages/requests/tests/server/item-source.test.ts`

**Interfaces:** Produces the event of Contracts.

- [ ] **Step 1:** Catalog test: 53 types, the new one last; a sample with `author: "agent"` type-checks and has only `requestId` and `author`. Run `bun test packages/contracts/tests/events`. Expect FAIL.
- [ ] **Step 2:** Add the type to `EventPayloads` and `EVENT_TYPE_KEYS`; add it to the ignored cases of `routeEvent` and of the facts projector. Run it again. Expect PASS.
- [ ] **Step 3:** Failing tests in `requests`: `decideDiscuss` and `decideReply` plan one event with author `user` and `agent`; replace the assertion `events` `toEqual([])` in `thread.test.ts`. "Discuss keeps the request open": both events are published, version, round and revision unchanged. "Refused message publishes nothing": `discuss` and `reply` on an answered question give `request-closed` and no event. "Message leaves the index alone": `requestItemSource.eventTypes` does not contain it.
- [ ] **Step 4:** Both decisions add `makeEvent(f, r, "request.message-posted", { requestId: r.id, author })`. `runCommand` already publishes after commit.
- [ ] **Step 5:** `bun test packages/contracts packages/requests packages/orchestrator packages/usage tests/web tests/repo && task lint:types`. Expect PASS; adjust only tests that count event types. Commit `feat(requests): publish an event for each discussion message`.

---

## Task 2: Banner of the dialog shell — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Hard
**Blocked by:** none

**Files (under `apps/web/src/lib/features/` unless named):**
- Modify: `dialogs/domain/{staleness.ts,item-version.ts}`, `dialogs/hooks/use-dialog-item.svelte.ts`, `dialogs/dialog-kind.ts`, `dialogs/components/DialogFrame.svelte`, `dev-fixture/server/fixture-source.ts`, `dev-fixture/remote/fixture.remote.ts`, `dev-fixture/hooks/use-fixture-actions.svelte.ts`, `dev-fixture/components/FixtureMain.svelte` (shows `latest` in `data-testid="latest"`), `tests/e2e/support/{dialogs-seed.ts,chat-dialog.ts}`, `tests/e2e/{chat-live,chat-remote}.check.ts` (import path of `holdRoute`)
- Create: `tests/e2e/support/hold-route.ts`
- Test: `tests/web/dialogs/{staleness.test.ts,item-version.test.ts}`, `tests/web/dev-fixture/fixture-source.test.ts`, `tests/e2e/live.check.ts`

**Interfaces:** Produces `showsStale`, `panelVersion`, `MainPanelProps.top`, `bumpFixturePanel`.

- [ ] **Step 1:** Failing tests:

```ts
const base = { rendered: "a", latest: "b", covered: false, shown: false };
expect(showsStale(base)).toBe(true);
expect(showsStale({ ...base, rendered: "a#1", latest: "a#2" })).toBe(false);
expect(showsStale({ ...base, covered: true })).toBe(false);
expect(showsStale({ ...base, covered: true, shown: true })).toBe(true);
expect(showsStale({ ...base, rendered: "b", covered: true, shown: true })).toBe(false);
expect(showsStale({ ...base, latest: null })).toBe(true);
expect(showsStale({ ...base, latest: undefined })).toBe(false);
expect([panelVersion("a#2"), panelVersion("a"), panelVersion(null)]).toEqual(["2", undefined, undefined]);
```

- [ ] **Step 2:** Implement both. In `DialogItemState`, `#shown = $state(false)` is set by an effect that reads the item version, `latest`, `#wakes` and `dialogMutations.covered("stack")` and stores `showsStale(...)`; `stale` is `!live && #shown`. The existing `onRelease` bump re-runs it.
- [ ] **Step 3:** `DialogFrame` passes `top={i === dialogs.stack.length - 1}` to `Main` and `Related`.
- [ ] **Step 4:** `bumpPanel(id)` counts apart from `versions`; `load` and the stream use `withPanelVersion(version, panel)` once the count is above 0. `FixtureMain` gets the buttons `Touch` and `Ping`, never disabled, which run `touchFixture` (with `activeWatches()`) and `pingFixture` inside `dialogMutations.run("stack", …)` and show `commands started: <n>` and `commands done: <n>`. Checks in `live.check.ts`, the last three with the command's response held by `holdRoute`:
  - "panel-only change raises no banner": `latest` changes, banner count 0, `Submit` enabled.
  - "own command raises no banner": `Touch`; wait until `latest` changed, banner count 0; release; `version` changed, banner count 0.
  - "other change during an own command": `Touch`, then `bumpFixture`, release; the banner appears.
  - "shown banner stays during an own command": `bumpFixture`, banner; `Ping`; `bumpFixture` again while held, `latest` changes, banner still visible and after `commands done: 1`.
- [ ] **Step 5:** `bun test tests/web/dialogs tests/web/dev-fixture && task lint && task e2e:technical:record -- tests/e2e/live.check.ts`, then replay all technical checks and journeys: many use the fixture dialog, whose screen gained two buttons. Record a stale entry again. Expect PASS. Commit `feat(dialogs): judge content changes by the item, outside own commands`, with the cache. Move `holdRoute` from `support/chat-dialog.ts` to `support/hold-route.ts` for this.

---

## Task 3: Shared live and chip helpers — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Normal
**Blocked by:** Task 2 (both edit `dialogs/domain.ts` and `dialogs/index.ts`)

**Files (under `apps/web/src/lib/`):**
- Move `features/timelines/` → `features/dialogs/`: `domain/{live-follower,refresh-gate,first-load,first-reads}.ts`, `hooks/{use-live-refresh,use-first-load,use-version-at-open}.svelte.ts`
- Move `features/timelines/` → `features/references/`: `components/LiveChip.svelte`, `hooks/use-chip-refresh.svelte.ts`
- Move: `features/specs/server/digest.ts` → `server/digest.ts`; `TITLES` of `features/timelines/domain/request-row.ts` → `shared/domain/request-kind-label.ts` as `REQUEST_KIND_LABELS`
- Modify: `features/dialogs/{domain.ts,index.ts}`, `features/references/index.ts`, `features/timelines/domain.ts` and the importers in `timelines` and `specs`
- Move tests: `tests/web/timelines/{live-follower,refresh-gate,first-load,first-reads}.test.ts` → `tests/web/dialogs/`
- Test: `tests/web/dialogs/client-imports.test.ts` (as `tests/web/timelines/client-imports.test.ts`, over the dialogs domain and hooks)

- [ ] **Step 1:** Move with `git mv`; pure parts are exported from `dialogs/domain.ts`, hooks from `dialogs/index.ts`, chip parts from `references/index.ts`. No re-export stays in `timelines`. No behaviour change.
- [ ] **Step 2:** `bun test tests/web tests/repo && task lint && task build:web`. Expect PASS with the same number of tests plus the new file.
- [ ] **Step 3:** `task e2e:technical:replay -- tests/e2e/timelines-live.check.ts tests/e2e/timelines-request-count.check.ts`. Expect PASS from the committed cache. Commit `refactor(web): share the live refresh and live chip helpers`.

---

## Task 4: Request domain — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Hard
**Blocked by:** Task 1, Task 3

**Files:**
- Create under `apps/web/src/lib/features/requests/`: `domain.ts`, `domain/{types,shown-reference,view,answer-mode,rounds,related,choice,answer-draft,answer-state,refusal,request-version}.ts`, `schemas/{answer.schema,discussion.schema}.ts`
- Test: `tests/web/requests/{support.ts,view.test.ts,answer-mode.test.ts,related.test.ts,choice.test.ts,answer-draft.test.ts,answer-state.test.ts,refusal.test.ts,request-version.test.ts,answer-schema.test.ts,client-imports.test.ts}`

**Interfaces:**
- Consumes: `RequestView`, `RequestErrorCode` (types of `@livespec/requests`), `REQUEST_KIND_LABELS`, `phaseLabel`.
- Produces: the types of Contracts, `requestDialogView(r: RequestView, digest: (s: string) => string): RequestDialogView`, `discussionView(r: RequestView): DiscussionView`, `requestVersion(r: RequestView, digest): string`, `offeredDraft(draft: AnswerDraft, mode: AnswerMode): AnswerDraft`, `isAnswerBlocked(s: { stale: boolean; viewVersion: string; itemVersion: string; sending: boolean }): boolean`, `REQUEST_DIALOG_EVENTS: readonly EventType[]`.

- [ ] **Step 1:** `support.ts` builds a stored `RequestView` (`requestView(over)`), default: blocking question of change `per-ip-cap` in `build` iteration 1 with options `X-Real-IP` (recommended) and `X-Forwarded-For`.
- [ ] **Step 2:** Failing tests, then `view.ts`, `shown-reference.ts`, `rounds.ts`:
  - phase text `Build`, and `Build (2)` for iteration 2; unit, attempt and session only when recorded.
  - "Change evidence is not marked": `trackVersion` false for a change, true for a requirement; a session is `{ sessionId }`; the label is the kind in words (`pull request`), never the id.
  - claims keep order and support; `earlier` holds every round below the current one, oldest first, with evidence, options, outcome and notes.
  - no id of the change, unit, session or request appears in any text field.
- [ ] **Step 3:** Failing tests, then `answer-mode.ts`:
  - open question: `form`; `ownAnswer` follows `allowOwnAnswer`; `later` only when not blocking and the kind is `question`; an open Stuck has neither.
  - "Where it is offered": `requestChanges` false for a question and for a Ship gate without an asker, true for a Ship gate with one and for a Shaping review without one, false for Stuck, Amendment and Scope decision.
  - awaiting revision: `awaiting` with the notes of the last `changes-requested` round; answered: the option's label or the own text; withdrawn: its reason; Shaping review `changes-requested`: the round's notes.
- [ ] **Step 4:** Failing tests, then `related.ts`: six groups in order for every request; each kind lands in the group the spec names; "Item cited twice" is listed once, by kind and id; the subject and the origin's unit and session are included; a gate's findings with their titles; earlier rounds as `round` rows in `History`; the request itself is not listed.
- [ ] **Step 5:** Failing tests, then `choice.ts`, `answer-draft.ts`, `answer-state.ts`:
  - `parseChoice("option:changes")` is `{ kind: "option", id: "changes" }`; `option:option:x` round-trips; `parseChoice("")`, `"option:"` and `"x"` are `undefined`.
  - "Option removed by a revision": a choice the mode does not offer becomes `null`, texts and comments stay; `changes` survives only with `requestChanges`, `own` only with `ownAnswer`.
  - "blocked while the view lags the item": blocked when stale and when the item part of the versions differs; not blocked when only the panel part does (`v` and `v#3`). "blocked while sending".
- [ ] **Step 6:** Failing tests, then the schemas and `refusal.ts`. Every line of the refusal copy has one test. `answerPreflightSchema`: no choice → path `choice`; `own` without text → `ownAnswer`; `changes` without notes ("Request changes without notes") and an option with `requiresNotes` without notes → `notes`. Discussion: spaces only and 20001 characters refused, 20000 accepted. `answerRefusal`: `stale` → `contentVersion`, `unknown-option` → `choice`, `invalid-answer` → `ownAnswer` for `own`, `notes` for `changes` and options, others without a path; `open-findings` and `shaping-refused` (domain message) as in the copy.
- [ ] **Step 7:** Failing tests, then `request-version.ts` per design D2, with `digest` as a parameter: "Closed request ignores its evidence" (open: another content version gives another version; answered and awaiting: the same), "New finding of a gate" (an added finding and a changed disposition each differ), a message changes only the panel part. `REQUEST_DIALOG_EVENTS` equals the list of design D4 taken from `EVENT_TYPES`, and holds no `change.*`.
- [ ] **Step 8:** `bun test tests/web/requests && task lint`, plus `clientViolations` over `domain.ts` and `schemas/`. Expect PASS. Commit `feat(web): request dialog view model`.

---

## Task 5: Service, item source and wiring — implements 5

**Covers:** 5.1, 5.2
**Difficulty:** Normal
**Blocked by:** Task 4

**Files:**
- Create: `apps/web/src/lib/features/requests/server/{request-views.service.ts,request-item-source.ts}`, `apps/web/src/lib/server/composition/wire-request-dialog.ts`
- Modify: `apps/web/src/lib/server/composition/{tokens.ts,wire.ts}`
- Test: `tests/web/requests/{request-views.service.test.ts,request-item-source.test.ts}`, `tests/web/composition/{request-dialog.test.ts,wire.test.ts}`

**Interfaces:**
- Consumes: `setupRequests`, `question`, `gate`, `shapingReview` of `packages/requests/tests/server/test-support.ts`; the functions of Task 4; `digestOf`.
- Produces: `createRequestViews(deps: { requests: Pick<RequestsService, "get">; answers: Pick<UserAnswers, "answer" | "requestChanges" | "discuss"> }): RequestViewsService`, `createRequestItemSource(views: Pick<RequestViewsService, "item" | "version">, bus: EventBus): DialogItemSource`, `RequestViewsToken`.

- [ ] **Step 1:** Failing service tests on the real requests service with its fakes: `view` makes one `resolveMany` call; an unknown id gives `undefined`/`null`; `answer` maps `option:a`, `own` and `changes` to the right command with notes, comments and content version, and returns the new view; "Content changed at submit" (evidence set to another version → `stale`, request open); "Chosen option removed before the submit" (`unknown-option`); "Open findings refuse a gate"; "Refused Shaping review" (`shaping-refused`, message of the fake, request open); `discuss` returns the discussion with the message.
- [ ] **Step 2:** Implement. `parseChoice` failing is `invalid-answer`; a request the service does not find is `request-not-found`.
- [ ] **Step 3:** Failing source tests: title is the ask as plain text, `version` equals the loaded version, `null` for an unknown or malformed id; it signals on `request.message-posted`, `doc.version-created`, `units.changed`, `reviews.changed`, `forge-item.changed`, `shaping.step-recorded`, not on `change.paused`; the release removes every subscription.
- [ ] **Step 4:** Implement with `watchEvents(bus, REQUEST_DIALOG_EVENTS, () => true)`. Bind the token in `wire-request-dialog.ts`, add `["request", …]` to `DialogItemSourcesToken`, add `request` to the sorted kinds in `wire.test.ts`.
- [ ] **Step 5:** `request-dialog.test.ts` "Request dialog resolves": wired app, a requirement stored through the docs service, a question citing it; load, watch, change the requirement, expect a signal and another version.
- [ ] **Step 6:** `bun test tests/web tests/repo && task lint`. Expect PASS. Commit `feat(web): serve requests as dialog items`.

---

## Task 6: Remote functions and hooks — implements 6

**Covers:** 6.1, 6.2
**Difficulty:** Hard
**Blocked by:** Task 5

**Files (under `apps/web/src/lib/features/requests/`):**
- Create: `remote/requests.remote.ts`, `hooks/{use-request-panel,use-answer-draft,use-answer-form,use-discussion,use-submit-shortcut}.svelte.ts`, `domain/submit-shortcut.ts`
- Modify: `features/shell/index.ts` (client-safe export of `waitingForYou`), `features/dialogs/index.ts` (the same for `getDraft`), `apps/web/src/hooks.server.ts` (temporary side-effect import of the remote file, removed in Task 7: `tests/repo/remote-files.test.ts` wants it reachable)
- Test: `tests/web/requests/{submit-shortcut.test.ts,client-imports.test.ts}`

**Interfaces:**
- Consumes: Tasks 2 to 5.
- Produces, each an exported interface with `readonly` members:
  - `useRequestPanel(props: { item: () => ItemView; latest: () => string | null | undefined }): { view: RequestDialogView | undefined; discussion: DiscussionView | undefined; ready: boolean; failed: boolean; now: number }`
  - `useAnswerDraft(id: () => string, mode: () => AnswerMode | undefined): AnswerDraftHook`
  - `useAnswerForm(input: { view: () => RequestDialogView; draft: AnswerDraftHook; stale: () => boolean; itemVersion: () => string }): { form; blocked: boolean; error: string | undefined; issues(path): readonly string[] }`; `instance: string` in the input names the dialog (`$props.id()`)
  - `useDiscussion(id: () => string, instance: string): { form; text: string; setText(text: string): void; sending: boolean; error: string | undefined }`
  - `useSubmitShortcut(input: { scope: () => string; top: () => boolean; form: () => HTMLFormElement | null }): void`

- [ ] **Step 1:** `requests.remote.ts`. Queries and forms answer 404 for `request-not-found`. `answerRequest` on success: `void getRequest(id).refresh()`, `void getItem({ kind: "request", id }).refresh()`, `await requested(watchItems, 4).reconnectAll()`, `void waitingForYou(projectId).reconnect()`. A refusal: `answerRefusal` → `invalid(issue.<path>(message))` or `invalid(message)`. `sendDiscussion` on success: `void getDiscussion(id).refresh()` and the same `reconnectAll`.
- [ ] **Step 2:** `useRequestPanel`: `getRequest` followed with `useLiveRefresh`, `latest` = the shown item's `itemVersion`, `shown` = `view.version`; `getDiscussion` followed with `latest` = `panelVersion(latest)`, `shown` = `discussion.version`. `ready` once both queries and `getDraft("request:<id>")`, whose cache entry `useDialogDraft` shares, have settled (`firstReadsSettled`), so both panels wait for the same three reads.
- [ ] **Step 3:** `useAnswerDraft` wraps `useDialogDraft("request:<id>", answerDraftSchema)` and shows `offeredDraft`; a setter writes the whole draft.
- [ ] **Step 4:** `useAnswerForm`: `answerRequest.for(`${id}@${instance}@${view.version}`).preflight(answerPreflightSchema(mode))` (deviation: with the version, because SvelteKit keeps server issues until the next submit, so a refusal goes with the Reload); the hidden field `id` always holds the request id. `enhance` returns at once while sending or blocked; else it runs `form.submit().updates(...activeWatches())` inside `dialogMutations.run("stack", …)`. Accepted → `await draft.clear()`. Refused → `reconnect()` every stream of `activeWatches()`. Thrown → `error` is `Your answer was not sent. Try again.`; nothing is rethrown. Only the submit itself is in that `try`: a failing `draft.clear()` or `reconnect()` is caught apart and shows nothing. The `reconnect()` after a refusal starts once `dialogMutations.run` has ended and is not awaited, so the form is usable at once. A refusal is shown only while `view.version` is the one that was submitted, so it goes with the Reload.
- [ ] **Step 5:** `useDiscussion` uses `sendDiscussion.for(`${id}@${instance}`)` with the hidden field `id`. It keeps its text in `$state`, clears it after an accepted send only when it still is the text that was sent, and catches failures the same way.
- [ ] **Step 6:** Failing test, then `submitsAnswer(focused: { form: unknown } | null, answerForm: unknown): boolean`: true without focus, outside any form and inside the answer form; false inside another form. The hook binds `mod+enter` in the dialog's scope only while `top()` holds, and calls `form.requestSubmit()` when it holds.
- [ ] **Step 7:** Run the Svelte autofixer on every hook, `bun test tests/web tests/repo && task lint && task build:web`. Expect PASS. Commit `feat(web): request dialog remote functions and hooks`.

---

## Task 7: Request dialog — implements 7

**Covers:** 7.1, 7.2, 7.3, 7.4
**Difficulty:** Hard
**Blocked by:** Task 6

**Files (under `apps/web/src/lib/features/requests/`):**
- Create: `request-views.ts` (registry), `kinds.ts`, `index.ts`, `components/{RequestMain,RequestHeader,EvidenceList,ShownItem,Briefing,Discussion,EarlierRounds,AnswerArea,AnswerOptions,RequestOutcome,RequestRelated}.svelte`
- Modify: `apps/web/src/routes/dialog-kinds.ts`, `apps/web/src/hooks.server.ts` (remove the import of Task 6), `apps/web/src/lib/features/dialogs/index.ts` if an export is missing
- Test: `tests/web/requests/{request-views.test.ts,client-imports.test.ts}`

- [ ] **Step 1:** Failing registry test "Registering a view": found after registration; the same object again is accepted; another object for the kind throws `request view already registered: plan-gate`. Implement as `dialogs/kinds.ts`. `registerAppDialogKinds` registers `requestKind` and `registerRequestViews(requestKindViews)`, a constant of `kinds.ts` holding `{ kind: "question" }`, so a reload in development registers the same object.
- [ ] **Step 2:** `RequestMain`: a column with its own `ScrollArea` for `EarlierRounds`, header, ask as `h2`, why now, `EvidenceList`, the kind's `Main` or the missing-view note, `Briefing`, `Discussion`; `AnswerArea` below it, outside the scroll area. The options scroll by themselves above a height of 40vh. Nothing of both panels renders before `ready`.
- [ ] **Step 3:** `ShownItem` renders a `ShownReference` with `LiveChip` (`ReferenceChip` for a forge item) and a session as the button `Session`, which opens its dialog. `LiveChip` gets a `trackVersion` prop, default `false` as today; evidence passes its own. Its `live` is `{ version: () => itemVersion(item.version), latest: () => itemVersion(latest) }`, so a chip follows its item before the Reload.
- [ ] **Step 4:** `AnswerOptions`: `RadioGroup` labelled `Answer` whose value is `draft.value.choice ?? ""`; each option shows label, consequence and the badges `recommended` and `Needs notes`. Hidden inputs of the form come from the draft through `form.fields.….as("hidden", …)`. Issues sit next to their field with `aria-describedby`; the notes field is `aria-required` when the choice needs notes. `Submit answer` is disabled while blocked. `Answer later` calls `closeTop`, with `onLater` as its description; a blocking question shows `onLater` as text.
- [ ] **Step 5:** `RequestOutcome` for the closed and awaiting modes. `RequestRelated` in the markup of `TimelineRelated` (`role="group"` per group). `Discussion`: list labelled `Discussion`, message box `Message to the agent`, no box when `view.answer.kind` is `closed`.
- [ ] **Step 6:** Svelte autofixer on every component, `bun ~/.agents/skills/svelte-coding-standards/scripts/check-structure.ts apps/web`, `bun test tests/web tests/repo && task lint && task build:web`. Expect PASS.
- [ ] **Step 7:** Look at it: `task dev:web`, seed with `seedTimeline` `running`, open its waiting question. Check light and dark theme, a 1280×720 window, keyboard order and that the answer area stays in view with 6 options. Commit `feat(web): request dialog`.

---

## Task 8: Dev fixture — implements 8

**Covers:** 8.1, 8.2, 8.3
**Difficulty:** Normal
**Blocked by:** Task 5

**Files (under `apps/web/src/lib/features/dev-fixture/`):**
- Create: `schemas/request-seed.ts`, `server/{request-seed.ts,request-seed-ports.ts,request-drive.ts}`
- Modify: `remote/fixture.remote.ts`, `server/{fixture-waiting.ts,handles.ts}`, `tests/journeys/support/seed.ts`, `tests/repo/journeys-check.ts`
- Create: `tests/e2e/support/requests-seed.ts`
- Test: `tests/web/dev-fixture/{request-seed.test.ts,fixture-waiting.test.ts}`, `tests/repo/journeys.test.ts`

**Interfaces:** Produces
- `seedRequest({ scenario }): { projectId: string; ids: Record<string, string> }` on project `acme/requests-<scenario>`; ids `request`, `per-ip-cap`.
- `driveRequest({ projectId, requestId, step })`, `step` one of `{ kind: "reply"; text } | { kind: "revise"; ask? } | { kind: "remove-option"; optionId } | { kind: "edit-requirement" } | { kind: "answer"; optionId } | { kind: "withdraw"; reason }`.

| Scenario | Request |
|---|---|
| `question` | blocking question `Which header is trusted?`, why now `The limiter needs the client address`, options `X-Real-IP` (recommended), `X-Forwarded-For`, own answer allowed; evidence requirement `Per-IP cap`, issue 12, change `per-ip-cap` in `build`; claims `Nginx sets X-Real-IP` citing `Per-IP cap` and `X-Forwarded-For can be spoofed` citing nothing; an asker; if not answered `The change waits`; one orchestrator chat message with its Request card |
| `not-blocking` | the same, not blocking, `The agent keeps X-Real-IP until then` |
| `needs-notes` | Scope decision with `Fix it here` and `Skip the check` (needs notes) |
| `gate`, `gate-awaiting`, `gate-round-2` | Define gate of `per-ip-cap` in `define` with an asker, citing `Per-IP cap`; then changes requested with `Split the scenario`; then revised |
| `answered`, `withdrawn` | the question answered `X-Real-IP` with `behind Nginx` and two messages; withdrawn with `change abandoned` |
| `small`, `large` | questions with 1 reference; with 20 references, 10 claims, 20 messages, 5 options |

- [ ] **Step 1:** Failing test per scenario on the composed fixture app (as `timeline-seed.test.ts`): the stored request read back has the state, round and texts of the table; a second seed after `resetFixtureState` works; reset leaves no request, draft or message row.
- [ ] **Step 2:** Implement over `RequestsToken`, `UserAnswersToken`, `writeSpecDelta` (`op: "change-requirement"`, `apply: true`, a new change name per call) and the forge seed of `chatSeedPorts`. The asker is `fixture-asker`; `origin.sessionId` stays unset, so no dialog names a session that does not exist. Reset also deletes the `dialog_drafts` rows with a `request:` key.
- [ ] **Step 3:** `createFixtureWaiting(stored?: () => Promise<WaitingRequests>)`, so existing callers keep working: `source.list` gives the fake rows, then the stored ones whose id is not among them. Test both parts and `clear`.
- [ ] **Step 4:** Add `seedRequest` to `SEED_ALLOWED` and the seed helper; test "Requests are seeded through the fixture": the checker accepts a helper calling `seedRequest` and refuses `driveRequest`.
- [ ] **Step 5:** `bun test tests/web/dev-fixture tests/repo && task lint`. Expect PASS. Commit `feat(dev-fixture): seed and drive requests`.

---

## Task 9: Technical checks — implements 9

**Covers:** 9.1, 9.2, 9.3, 9.4
**Difficulty:** Hard
**Blocked by:** Task 7, Task 8

**Files:**
- Create: `tests/web/requests/requests-remote.test.ts`, `e2e/platform.ts`, `tests/e2e/{requests-live.check.ts,requests-answer.check.ts,requests-remote.check.ts,requests-render.check.ts,requests-request-count.check.ts}`, `tests/e2e/support/requests-dialog.ts`
- Modify: `tests/repo/native-actions.json` if a step cannot be an agent step; `tests/journeys/chat-open.journey.ts` (its owner-approved `fixPlatform` moves to `e2e/platform.ts`)

- [ ] **Step 1:** `requests-live.check.ts`: "Evidence changes while open" (choose, `edit-requirement`, banner, chip `changed`, `Submit answer` disabled, Reload, choice kept, submit works), "Awaited revision arrives" (`gate-awaiting`, `revise`), "Revision waits for the reload" (`revise` with another ask), "Answered in another tab" (second screen of the context), "Own answer raises no banner" (submit, expect the outcome, then `quietFor` a short window with banner count 0; the held-response proof is the shell's check of Task 2), "Reply arrives live", "Option removed by a revision".
- [ ] **Step 2:** `requests-answer.check.ts`: "Content changed at submit" (`gateRequests` holds `watchItems` from before the page opens; `edit-requirement`; submit; the refusal shows and the choice stays; release; the banner appears), "Failed submit keeps the input" (`answerRequest` aborted), "Shortcut in the message box" (with `fixPlatform`), "Blank message is refused", "Submitted draft stays gone" (`getDraft` is `null` after `quietFor` the 500 ms save delay), "Draft cannot be read" (`getDraft` aborted), "Form waits for the draft" (held; no radio group until released), "Notes too large to save" (needs a native fill: 70000 characters, listed as `not-expressible`), "Two requests keep their own input" (stack of two), "Same request twice in the stack" (question → change chip → waiting chip of the timeline → answer on top → close two → the first shows the answer).
- [ ] **Step 3:** `requests-remote.check.ts`: "Unknown request is refused" (the two queries: 404, and 400 for a malformed id), "Answer updates in the same request" (no `getRequest` or `getItem` after the submit). The two forms are posted to the built server in `requests-remote.test.ts`, as `tests/web/telemetry/remote-trace.test.ts` posts `saveAppConfig`: an unknown id answers error status 404, a malformed one an issue.
- [ ] **Step 4:** `requests-render.check.ts`: "Unknown request", "Changed evidence is marked", "Closed request has no message box", "Blocking question", "Withdrawn request", and text with `<b>x</b>` shown as characters.
- [ ] **Step 5:** `requests-request-count.check.ts` "Small and large request": fixed remote names equal, each batch at most once, `resolveMany` equal; patterned on `timelines-request-count.check.ts`.
- [ ] **Step 6:** Record each file with `task e2e:technical:record -- <file> --workers 1`, `bun fmt --no-script .e2e/cache`, replay strictly, `bun test tests/repo`. Expect PASS. Commit `test(web): technical checks of the request dialog`, with the cache.

---

## Task 10: Journeys, docs and the full gate — implements 10

**Covers:** 10.1, 10.2, 10.3, 10.4, 10.5, 10.6
**Difficulty:** Hard
**Blocked by:** Task 7, Task 8, Task 9 (Task 9 added so both do not write `.e2e/cache/` and `native-actions.json` at once)

**Files:**
- Create: `tests/journeys/{request-read.journey.ts,request-answer.journey.ts}`
- Modify: `tests/journeys/notifications.journey.ts`, journeys and checks the replay shows as broken, `.e2e/cache/**`, `docs/design/workbench/{10-user-and-web-ui.md,03-change-breakdown.md}`

- [ ] **Step 1:** `request-read.journey.ts`: the journeys marked "read" in the list below. "Evidence opens on top" types the note, opens and closes the requirement, then expects the note.
- [ ] **Step 2:** `request-answer.journey.ts`: those marked "answer". "Answer a question" opens `/projects/<id>?d=request:<id>`, checks `1 waiting for you`, submits, and expects the answer, no message box and no badge. "Submit with the keyboard" calls `fixPlatform` first, so `Ctrl+Enter` is the shortcut on every host.
- [ ] **Step 3:** The notification journey seeds `question` with `seedRequest` and expects the ask in the one dialog.
- [ ] **Step 4:** Record with `--workers 1`, format the cache, then run both full replays. A broken older test is repaired where it relied on an unregistered `request` kind or on badges without stored requests; a changed expectation is explained in `apply.md`.
- [ ] **Step 5:** Docs: `10-user-and-web-ui.md` §2 (Answer later only on non-blocking questions; the example shows a related panel, not a peek panel), the related groups of a request as settled, and the Amendment choices as they are (`approve`, `reject`); the `ui-finding-dialog` (#429) row in `03-change-breakdown.md`.
- [ ] **Step 6:** `task check && task e2e:technical:replay && task e2e:journeys:replay`. Expect PASS. Write the scenario ↔ journey matrix into `apply.md`. Commit `test(web): user journeys of the request dialog`.

---

## Task 11: Version of the prefilled request chip — implements 11

**Covers:** 11.1, 11.2
**Difficulty:** Easy
**Blocked by:** Task 5, Task 8, Task 10

**Files:**
- Modify: `apps/web/src/lib/features/requests/server/request-views.service.ts`, `tests/journeys/chat-prefill.journey.ts`
- Test: `tests/web/requests/request-item-source.test.ts`

- [ ] **Step 1:** Failing test: `load` of an answered question gives `itemVersion` equal to the stored request's `version`, which is above 1; a discussion message leaves it unchanged.
- [ ] **Step 2:** `itemOf` sets `itemVersion: r.version`.
- [ ] **Step 3:** Journey `Composer prefilled from the dialog below / Prefilled request chip is current` in the pattern of its siblings, seeded with `seedRequest("answered")`. Seen failing without Step 2. Record, replay. Commit `fix(web): prefill the chat with the request version the dialog shows`.

---

## Scenario → test

### ui-request-frame

Journeys: R = `tests/journeys/request-read.journey.ts`, A = `tests/journeys/request-answer.journey.ts`, titled `<Requirement> / <Scenario>`.

- Request opens from the chat → R
- Waiting row opens the request → R
- Unknown request → `requests-render.check.ts`
- Question header → R; no ids in texts: `view.test.ts`
- Evidence opens on top → R
- Changed evidence is marked → `requests-render.check.ts`
- Change evidence is not marked → `view.test.ts`
- Unsupported claim is marked → R
- Message does not answer → A
- Reply arrives live → `requests-live.check.ts`
- Blank message is refused → `requests-answer.check.ts`, `answer-schema.test.ts`
- Too long message is refused → `requests-answer.check.ts`, `answer-schema.test.ts`
- Closed request has no message box → `requests-render.check.ts`
- Recommended option is not chosen → R
- Submit without a choice → A
- Option that needs notes → A
- Answer a question → A
- Failed submit keeps the input → `requests-answer.check.ts`
- Open findings refuse a gate → `request-views.service.test.ts`, `refusal.test.ts`
- Refused Shaping review → `request-views.service.test.ts`, `refusal.test.ts`
- Submit with the keyboard → A
- Shortcut in the message box → `requests-answer.check.ts`, `submit-shortcut.test.ts`
- Own answer → A
- Answer later → A
- Blocking question → `requests-render.check.ts`, `answer-mode.test.ts`
- Request changes on a gate → A
- Gate that awaits a revision → R
- Request changes without notes → `requests-answer.check.ts`, `answer-schema.test.ts`
- Where it is offered → `answer-mode.test.ts`
- Evidence changes while open → `requests-live.check.ts`
- Answered in another tab → `requests-live.check.ts`
- New finding of a gate → `request-version.test.ts`
- Own answer raises no banner → `requests-live.check.ts`
- Closed request ignores its evidence → `request-version.test.ts`
- Awaited revision arrives → `requests-live.check.ts`
- Revision waits for the reload → `requests-live.check.ts`
- Content changed at submit → `requests-answer.check.ts`, `request-views.service.test.ts`
- Chosen option removed before the submit → `requests-answer.check.ts`, `request-views.service.test.ts`, `refusal.test.ts`
- Draft answer survives closing → A
- Option removed by a revision → `requests-live.check.ts`, `answer-draft.test.ts`
- Draft cannot be read → `requests-answer.check.ts`
- Notes too large to save → `requests-answer.check.ts`
- Submitted draft stays gone → `requests-answer.check.ts`
- Answered request → R
- Withdrawn request → `requests-render.check.ts`
- Earlier rounds are folded → R
- Groups of a question → R
- Item cited twice → `related.test.ts`
- Kind without a view → A
- Registering a view → `request-views.test.ts`
- Unknown request is refused → `requests-remote.check.ts` (queries), `requests-remote.test.ts` (forms)
- Same request twice in the stack → `requests-answer.check.ts`
- Answer updates in the same request → `requests-remote.check.ts`
- Small and large request → `requests-request-count.check.ts`

### requests

- Discuss keeps the request open → `packages/requests/tests/domain/thread.test.ts`, `packages/requests/tests/user/answers.test.ts`
- Refused message publishes nothing → `packages/requests/tests/user/answers.test.ts`
- Answered request is indexed closed → *existing* `packages/requests/tests/server/item-source.test.ts`
- Message leaves the index alone → `packages/requests/tests/server/item-source.test.ts`

### domain-contracts

- Catalog is closed and complete · Payloads carry their subjects · Request message event → `packages/contracts/tests/events/catalog.test.ts`
- Session activity event · Handlers switch exhaustively · Workflow outcome events · Input and routing events · Change lifecycle events · Request round events · Docs live signals · Shaping lifecycle events · Decider event with a tier move · Project removed event · Units changed event · Chat message event · Reviews changed event · Scouts changed event · Session state event · Forge item changed event · Shipment changed event → *existing* `packages/contracts/tests/events/catalog.test.ts`

### ui-shell-dialogs

- Banner on change · Item removed while open · Reload clears the banner → *existing* `tests/e2e/live.check.ts`
- Panel-only change raises no banner → `tests/e2e/live.check.ts`, `tests/web/dialogs/staleness.test.ts`
- Own command raises no banner → `tests/e2e/live.check.ts`, `tests/web/dialogs/staleness.test.ts`
- Shown banner stays during an own command → `tests/e2e/live.check.ts`, `tests/web/dialogs/staleness.test.ts`
- Other change during an own command → `tests/e2e/live.check.ts`, `tests/web/dialogs/staleness.test.ts`

### notifications

- Link of a request → *existing* `tests/web/notifications/link.test.ts`
- Opening a notification link opens the request dialog → `tests/journeys/notifications.journey.ts`

### user-journeys

- Seed does not operate the UI · Usage is seeded through the fixture · Settings data is seeded through the fixture · Waiting requests are seeded through the fixture · Chat is seeded through the fixture · Timelines are seeded through the fixture · Pools are seeded through the fixture → *existing* `tests/repo/journeys.test.ts`
- Clone progress is held by the fixture → *existing* `tests/journeys/connections-projects.journey.ts`
- Requests are seeded through the fixture → `tests/repo/journeys.test.ts`, `tests/web/dev-fixture/request-seed.test.ts`

### ui-chat

- Prefilled chip · Draft is kept · Untouched prefill is replaced · Prefilled spec chip is current · Prefilled Shaping chip is current · Prefilled change chip is current → *existing* journeys `Composer prefilled from the dialog below / …`
- Prefilled request chip is current → `tests/journeys/chat-prefill.journey.ts`, `tests/web/requests/request-item-source.test.ts`

### composition-root

- Request dialog resolves → `tests/web/composition/request-dialog.test.ts`
