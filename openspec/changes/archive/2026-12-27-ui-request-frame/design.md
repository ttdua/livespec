## Context

`brainstorm.md` holds the intent, scope and product decisions. This document covers how they are built.

Facts of the merged code that shape the design:

- `RequestsService.get(id)` returns everything the dialog shows: content, state, rounds, thread, content version, claims with support, evidence resolutions and gate findings. `UserAnswers` holds `answer`, `requestChanges` and `discuss`.
- The content version covers the revision and the evidence, not the state. A request answered elsewhere keeps its content version.
- Item sources feed the reference index inside the writing transaction, so the index is current when an event is delivered.
- The dialog frame compares whole version strings, also the panel part that `withPanelVersion` adds.
- `query.live` streams re-read every dialog of the stack at each signal.
- SvelteKit 3.6.0 drops refreshed queries and reconnects when a form answers with issues, and replaces the page with the error page when an `enhance` callback throws.
- `attention` and `waitingRequests` of the dev fixture count only fake rows.

## Goals / Non-Goals

**Goals:**

- One place for the rules that protect an answer.
- One reference batch and a fixed number of reads per opening.
- A seam that lets a later change add its view without touching the frame.

**Non-Goals:**

- Views of the other request kinds, unit and finding dialogs, the agent's reply tool.
- Writing inline comments. The answer and its draft only carry them.
- Changing which evidence makes a request stale.

## Decisions

### D1. Feature `features/requests`, over the requests service only

The view model needs one `requests.get(id)`. The names of the change, unit and Shaping come from reference chips, so the feature reads no other module. Pure functions in `domain/` build the view; `server/` holds the reads, the answer mapping and the item source.

### D2. Three reads, one per rate of change

| Read | Holds | Refreshed when |
|---|---|---|
| `getItem({ kind: "request", id })` | title (the ask) and version | Reload, or the user's own command |
| `getRequest(id)` | the whole view with its related groups | `getItem` shows another version |
| `getDiscussion(id)` | the thread | the panel part of the live version changes |

- The version of a request that can be answered is `digest(request version, content version, findings with their dispositions)`; of a closed or awaiting one `digest(request version)`. The message count is the panel part. The request version covers an answer, withdrawal or Request changes made elsewhere.
- Without the split, answering an amendment would raise the banner on its own outcome: applying it raises the plan's version, which the cited unit shares.
- `getRequest` follows the version the frame shows, not the live one, so new content appears only after Reload.

*Alternative:* the thread inside `getRequest`. Rejected: a reply would re-read the request and could swap its content before the user reloads.

### D3. The banner compares the item part, outside own commands

`stale` compares `itemVersion` of both versions. While one of the page's own commands runs, a new live version is not judged and the banner stays as it was. It is judged again when `dialogMutations` releases, after the response was applied. Without this the user's own answer would flash "Content changed". The rule is a pure function, `showsStale`, so it is tested without a browser.

### D4. What wakes a request dialog

The source signals on every `request.*`, `shaping.*`, `doc.version-created`, `units.changed`, `reviews.changed` and `forge-item.changed` event, of any project: `watch` gets only an id, and an event between a lookup and the subscription would be lost. `liveValue` drops an unchanged version, so the cost is one `requests.get` per event and open dialog. `change.*` is left out because the content version ignores changes.

### D5. One form for every answer

`answerRequest` is one `form`, used as `answerRequest.for(<request id>@<dialog instance>@<view version>)`; the version makes the issues of a refusal go with the Reload. The issue names `for(requestId)`, but the stack may hold a request twice (question → its change → the same question), and SvelteKit throws when one instance is attached to two `<form>` elements. The request id travels in a hidden field. Its field `choice` is `option:<id>`, `own` or `changes`. The prefix keeps an agent's option id from ever meaning Request changes.

- Visible controls belong to the draft; hidden inputs feed the form, as in the chat composer. SvelteKit prefers its own kept input over a new default, which would show one request's input in another (#409).
- The preflight schema is built from the request: a choice is required, `own` needs its text, `changes` and an option marked `requiresNotes` need notes. The server checks again through the domain.
- Refusals become issues with copy of our own: `stale` on `contentVersion`, `unknown-option` on `choice`, `invalid-answer` on the text it is about, the rest on the form. `request-not-found` is a 404.
- After every refusal the hook reconnects the stack's streams, because the response cannot carry the new version and the banner with its Reload must appear. Every refusal, not only `stale`: the domain checks the option and its notes before the version, so a revision that removed the option answers `unknown-option`.
- A failed request is caught and shown in the form, so the page and the input stay. A failure of the steps after an accepted answer (clearing the draft, reconnecting) never reads as an answer that was not sent.

On success the server refreshes `getRequest` and `getItem` in the same response (a failed read then belongs to the query, and never reads as an answer that was not sent), reconnects the requested `watchItems` and `waitingForYou(projectId)`. The last needs no help from the client. When no page shows the badge, SvelteKit keeps the value and may show it for a moment when a page with the badge opens; its stream corrects it.

### D6. Draft

Key `request:<id>`, value `{ choice, ownAnswer, notes, comments }`.

- The requests package already clears it after an answer. The hook also calls `draft.clear()`, which cancels a save that is still pending; otherwise that save would bring the draft back.
- The dialog shows its content once the view, the discussion and the stored draft were each read or failed. Before that a first edit would overwrite stored notes; and a draft that cannot be read must not block the answer.
- A stored choice the content no longer offers is shown as no choice. The texts stay.

### D7. The view per kind is registered

`registerRequestViews([{ kind, Main? }])` runs where dialog kinds are registered. `Main` gets the view, the answer draft and `stale`. `question` registers without a `Main`, because its candidates are the options of the frame. A kind without an entry shows a note that points to the evidence.

*Alternative:* a record inside the feature. Rejected: the features of later changes import the frame's types, so the frame importing them would close a cycle.

### D8. Chips

- Chips follow the live version, not the shown one, so a chip marks at once which evidence changed while the ask, options and rounds wait for Reload.
- A chip whose data the page already holds reads it again at the mount, not when the first live version arrives, so it goes with the batch of the chips that load for the first time. Chips of one query share that read only while its request is not sent (`createOncePerFlush`): SvelteKit sends one more, empty, batch request for each repeat of its only query.
- Livespec evidence chips compare versions, except a `change`, whose version moves with every step. Issue and pull request chips have no `changed` mark today; what their versions mean is open in #405, so this change does not add one.
- A missing item shows its kind in words, not its id.
- A session is a button, not a chip: sessions are not in the reference index (#354).
- Main and related panel render their chips once all three reads and the draft have settled, so they share one batch.

### D9. Shared code moves to its owner

`useLiveRefresh`, `useFirstLoad`, `useVersionAtOpen` and their pure parts serve any dialog, so they move from `timelines` to `dialogs`; `LiveChip` and `useChipRefresh` move to `references`. `digestOf` moves to `lib/server`, and the labels of the request kinds to `lib/shared/domain`. Four more changes will need them, and importing them from `timelines` would tie every review screen to it.

### D10. Event `request.message-posted`

Payload `{ requestId, author }`, with `author` `user` or `agent`, published by `discuss` and `reply` after commit. No text, as in every event. Consumers that follow `request.*` (board, chat, timelines) read once more; that is one bounded read and keeps their specified event lists true. The orchestrator and usage ignore it, and it does not notify.

### D11. Submit shortcut

`mod+Enter` in the dialog's scope submits the answer form through `requestSubmit()`, so preflight and `enhance` run. Only the top dialog binds it, told by a new `top` in `MainPanelProps`: the scope is named after the item, so two dialogs of one request share it and a second binding throws. It does nothing while the focus is in another form: in the message box the user means the message, not the answer.

### D12. Fixtures

- `seedRequest({ scenario })` stores requests through the real services and returns ids by name. `driveRequest` replies, revises, edits the cited requirement, answers or withdraws while a dialog is open.
- The fixture's waiting source lists its fake rows and then the project's stored requests, so the badge follows a real answer.

### D13. The request item gives its version

`ItemView.itemVersion` of a request is `request.version`, the version the reference index holds. Without it the chat, opened from a request dialog, prefills a chip of version 1, which reads `changed` as soon as it is sent. Requested in a comment on #249 after #232 did the same for changes and Shapings.

## Risks / Trade-offs

- [A request that cites a unit goes stale whenever any unit of the change records something, because units are indexed at their plan's version] → Specified behaviour of `units-and-evidence` and `requests`, not changed here. The draft and the form survive Reload. A follow-up issue is proposed at the final gate.
- [Comments given with an answer are stored but not sent to the agent; only Request changes sends them] → Nothing writes comments yet. #53 adds them and must close this.
- [A gate can be approved before its own view exists] → The dialog says that the view is missing and lists the evidence.
- [Other open branches also add event types] → The catalog test fails on a wrong count, so a merge cannot hide it.
- [More real requests now count in fixture badges] → The full replay of both browser groups runs before the change is finished.
- [Moving hooks touches `timelines`] → Its tests and checks run unchanged except for import paths.

## Migration Plan

No data migration. Rolling back removes the dialog; requests, answers and drafts stay valid.
