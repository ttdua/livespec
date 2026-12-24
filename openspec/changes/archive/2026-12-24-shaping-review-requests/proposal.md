## Why

A submitted Shaping brief claims to open a review, but no request is stored, and nothing connects an answer to the Shaping. The user has nothing to open in "waiting for you", and no user action can approve a Shaping, so no change is ever created from one (#195). The review dialog (#53) is blocked until a stored request exists. This change stores the review with the brief and lets the user's answer decide the Shaping, so an idea can become changes.

## What Changes

**Submitting a brief**
- From: the review port returns an id derived from its key and stores nothing.
- To: one open `shaping-review` request is stored in the brief's transaction, citing the Shaping and carrying the brief and findings as its briefing.
- Impact: non-breaking for the agent tool; the returned request id can now be read.

**Approving and requesting changes**
- From: commands of the Shapings service that nothing calls.
- To: they run only as part of the user's answer to the review request, in one transaction. A refused approval leaves the request open and the Shaping in review.
- Impact: **breaking** inside the workspace. `approve` and `requestChanges` leave the Shapings service.

**Request changes on a Shaping review**
- From: a request stays open and waits for a revision by its asker.
- To: a Shaping review closes with its notes, which go to the Shaping's current session; the next brief opens a new request. Other kinds are unchanged.

**Declining a Shaping in review**
- From: the review request is left to its owner.
- To: it is withdrawn in the same transaction.

**Shapings as reference items**
- A new reference kind `shaping`, indexed for search and resolution. Its version rises when sources, related issues or findings change, not when progress is reported.
- This takes the kind and the item source out of #232. The chat's use of them (prefilled chip, redirect search) and the orchestrator's target parser stay there.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `shaping`: the review request's content and withdrawal, decisions made only through the review request, Shapings as reference items, a new `review` entry and the `@livespec/references` dependency.
- `requests`: the Shaping review's evidence, in-transaction opening and withdrawal, its decision together with the Shaping, closing on Request changes, and Inputs to the Shaping's current session.
- `references-search`: the reference kind `shaping`.
- `composition-root`: the adapters between the two modules and the Shaping item source.
- `usage-metrics`: a request's waiting time also ends when it is withdrawn and when Request changes closes a Shaping review. Without this, every reviewed round would count as waiting for the user for ever. The usage screen says `closed in` instead of `answered in`.
- `ui-chat`, `ui-shell-dialogs`: wording only. Three sentences explain today's display by Shapings not being referenceable, which stops being true. The display does not change.

## Impact

- **Packages:** `packages/references` (kinds), `packages/shapings`, `packages/requests`, `packages/usage` (facts projector), and the description of `submit_shaping_brief` in `packages/mcp`.
- **Web app:** `apps/web/src/lib/server/composition/` (Shapings and requests wiring) and the development board seed that approves a Shaping.
- **Database:** no migration. A Shaping already in review has no stored request; it can be declined but not approved. The workbench has not been released.
- **User interface:** no new screen. A Shaping in review now also counts as a waiting request, so the attention count and notifications include it.
- **Docs:** `docs/design/workbench/30-platform.md` §7.
- **Scenarios that keep their name with new content:** `shaping` "Late review answer after decline" and "An agent cannot approve" now go through the `review` entry; in `requests`, "Shaping review answer carries gate" now covers Request changes, because an approval sends no Input.
