## Why

livespec already asks the user for decisions: questions, gates, Stuck reports, amendments and Shaping reviews. Every one of them is stored, listed and announced, but no screen can answer it: its chip opens nothing and its notification link shows "Not found". Work that waits for an answer stays blocked. This change adds the one dialog every request opens in, with everything needed to decide and the form that records the answer. Four later changes only add their kind's view to it.

## What Changes

- New dialog kind `request`, opened from chat cards, `Waiting for you` rows, request chips, timelines and notification links.
- A frame that is the same for every kind: where the request was raised, the ask, why now, evidence chips, the agent's briefing with unsupported claims marked, a discussion that never answers, options with consequences, notes and submit, earlier rounds folded at the top.
- The Question as the first complete kind: candidates, your own answer, answer later.
- Request changes on gates.
- A place for one main view per request kind. A kind without one says so and can still be answered.
- An answer is refused when the content changed since the user read it; a draft survives closing.
- Dev fixture functions `seedRequest` and `driveRequest`, and one journey per user scenario.

**Discussion messages**
- From: storing a message publishes nothing.
- To: it publishes `request.message-posted`.
- Reason: an open dialog must show a reply without a reload.
- Impact: non-breaking; one more type in the closed event catalog.

**"Content changed" banner**
- From: any new version of a dialog's item raises it.
- To: a change only a panel shows does not, and neither does the user's own command.
- Reason: a reply, or the user's own answer, must not disable the answer.
- Impact: non-breaking.

**Notification link**
- From: may show "Not found" while no `request` kind exists.
- To: shows the request.
- Impact: fulfils the existing link.

## Capabilities

### New Capabilities
- `ui-request-frame`: the request dialog: its frame, the Question, answering, Request changes, discussion, staleness, drafts, related groups, the main view per kind, remote functions and request budget.

### Modified Capabilities
- `requests`: "Discussion does not answer": a stored message publishes an event; "Request reference items": the index does not follow it.
- `domain-contracts`: "Domain event catalog": the type `request.message-posted`.
- `ui-shell-dialogs`: "Content changed banner": panel-only changes and own commands raise no banner.
- `ui-chat`: "Composer prefilled from the dialog below": a chip prefilled from a request dialog carries the version the dialog shows.
- `notifications`: "Notification links": the link opens the request's dialog.
- `user-journeys`: "Seeding outside the agent": the allowlist gains `seedRequest`.
- `composition-root`: the item source of the dialog kind `request`.

## Impact

- **Code:** `packages/contracts`, `packages/requests`; the exhaustive event switches of `packages/orchestrator` and `packages/usage`; `apps/web` (new `features/requests`; `dialogs`, `references`, `timelines`, `specs`, `dev-fixture`, composition); `tests/`.
- **APIs:** one event type added. No existing signature changes.
- **Database:** none.
- **Dependencies:** none added.
- **Moved, not changed:** the live refresh hooks from `timelines` to `dialogs`, the live chip to `references`.
- **Later changes:** #53, #54, #55 and #250 register their kind's view; #337 gives agents the tool to reply; #429 adds the finding dialog.
