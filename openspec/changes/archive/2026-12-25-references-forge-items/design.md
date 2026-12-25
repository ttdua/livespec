## Context

`brainstorm.md` holds the agreed behaviour. The technical facts that shape the solution:

- The reference index is written only by item sources, from domain events, inside the transaction that records them. No module owns issues and pull requests, and no event describes one.
- `query.batch` groups browser requests. A `command` does not, but its response can carry refreshed queries (`requested(query, limit).refreshAll()`), also for `query.batch`.
- A page with the chat open already holds about five live streams. Browsers allow six HTTP/1.1 connections per host, so another stream could block every other request.
- `EventBus.publish` waits for its handlers, and `postUserMessage` publishes `chat.message-posted` before it hands the message to the orchestrator.
- GitHub's GraphQL API answers many `issueOrPullRequest(number:)` fields in one request, with `null` and a `NOT_FOUND` error for a number that does not exist, next to the data of the others. Gitea has no GraphQL and no filter by numbers. Both were checked against the live APIs.
- `EvidenceResolver.resolveMany` serves opening a request, reading it and answering it.

## Goals / Non-Goals

**Goals:** a chip never waits for the forge; no number is read twice at the same time; an older answer never replaces a newer one; the index and the copy never disagree.

**Non-Goals:** checks and review comments (#234), reading a whole repository, webhooks, deleting copies, changing what a Shaping reads.

## Decisions

**D1. A new package `@livespec/forge-items` owns the copies.** It holds the version rule (`domain/`), the tables, the service and the item source. It declares the small forge port it needs, so it depends only on `contracts`, `references` and `store`.
*Alternative:* put it in `references`. Rejected: that package indexes items other modules own; it has no forge and no item of its own.
*Alternative:* put it in `forge`. Rejected: that package adapts forge APIs and knows no project.

**D2. Two tables.** `forge_items` holds one row per project and number, because issues and pull requests share one number space. `forge_item_misses` holds the numbers the forge does not know and when that was checked. A miss is not a half-empty item, and it must outlive the render that found it.
An item with a copy that disappears from the forge keeps its copy; only its read time moves.
A reference whose kind differs from the copy's kind (`issue/30` for pull request 30) is missing, as in both adapters.

**D3. The version rule is pure.** `applyRead(previous, read, readAt)` returns the next copy and whether it changed. The version starts at 1 and goes up by 1 when the kind, title, body or state differs. Only a new or changed copy records `forge-item.changed`, so repeated reads cause no index write and no UI refresh.
All items of one forge answer are written in one transaction. Each item is its own aggregate; the shared transaction only saves writes, and no rule spans two items.

**D4. The read time is the moment the read started.** The content is at least that new. It also makes the client's timer exact: a refresh sent one minute after the last answer always finds the copy old.

**D5. Three load modes, one table of running reads.**

| Mode | Used by | Reads when |
|---|---|---|
| `if-old` | chips on screen, `read_item`, evidence | the copy is absent or at least 1 minute old |
| `now` | a sent message, changed checks, return from the forge page | always |
| `after-write` | the application's own forge writes | always, without joining a running read |

Every mode except `after-write` joins a running read of the same number, `if-old` even when the copy is fresh. That is what gives the orchestrator the result of the forced read of a new message. A running read is registered synchronously, before anything is awaited.
An `after-write` read takes over the number. A read that is no longer the registered one drops its result for that number, so a slow answer from before a merge cannot bring back `open`. Whoever waited for the dropped read waits for the new one. Ownership is checked inside the store transaction, right before the write, because the transaction may have waited for the store's only connection. The outcome of a read is kept per number, from the last read that owned it. When a load stops waiting, the numbers whose reads have ended keep their outcome; the others have none.

**D6. Waiting is limited: 10 seconds for agents and evidence, 2 seconds for the browser.** The caller then gets what is stored; the read goes on and is stored when it ends. 10 seconds is the limit the orchestrator already uses for forge reads. The browser's limit is short because a waiting command holds one of the few connections a page has left; the refresher also sends its commands one after another. A chip whose read takes longer is updated by the chat's live stream, or by the next refresh on a page without the chat.

**D6a. Closing wakes the waiters.** `close()` marks the service closed, takes every running read's ownership away, wakes waiting loads and waits for store work in progress, not for the forge. The closed mark is checked again before a read is registered and before the forge is called.

**D7. `load` answers per item: `known`, `missing` or `unread`.** `unread` means that there is no copy and the forge gave no answer. A miss whose new read failed is also `unread`, because "missing" would then be a guess. `lookup` answers the same shape from the store only, and keeps showing the miss.

**D8. `ForgePort.getItems(repo, numbers)`** returns the found items with their body and leaves out unknown numbers. A repository that cannot be found is a failure, never an empty answer.
- **GitHub:** GraphQL, 50 numbers per request, through the same token, retry and redaction code as REST. The endpoint is `https://api.github.com/graphql`, and `https://<host>/api/graphql` for GitHub Enterprise. A rate limit error in a 200 answer is `rate-limited` at once; the short wait applies only to the HTTP answers 403 and 429, where the headers tell how long to wait.
- **Gitea:** one issue read per number, at most 5 at once. When any answer is 404, one read of the repository tells an unknown number from a lost repository.
*Alternative:* REST for both. Rejected: a screen with 50 old chips would cost 50 GitHub requests every minute.

**D9. Chips read the copies, not `ReferenceSearch.resolveMany`.** This differs from the scope proposed in #231. A chip needs the read time and the misses, which the index does not hold. Reading both would be two queries for the same title and state. The index is fed from the same row in the same transaction and serves search, `read_item` and evidence.

**D10. No new live stream.** Chips are updated in two ways:
1. The response of the refresh command carries every chip it was asked about, read from the copies again, whether or not the forge was read.
2. `watchChat` gains a `forge` counter, raised by `forge-item.changed`, so forced reads reach an open chat at once. The chip queries are shared by the page, so a chip in a dialog above the chat updates too.
The chat also hears of copies its own refresh changed and resolves its forge chips once more. This costs no forge read, and several events lead to at most one running and one following batch.
Chips on a page without the chat follow a change made elsewhere at the next refresh: usually within a minute, at most two when the copy was almost a minute old when first shown.

**D10a. A mutation's response never hides a changed copy.** The response of `sendMessage` carries the new chat versions but no forge chips. The chat therefore keeps its old `forge` baseline when it takes over the versions of a response, so the chips are refreshed afterwards.

**D11. One refresher per page.** Mounted forge chips register with it. It collects the chips that are due into one command per project, then arms a timer of one minute after the answer. While the page is hidden it sends nothing. It stops waiting for a command after 30 seconds, so a stalled request cannot stop all refreshing. It asks for one item at most once a minute unless forced; without that limit a failing forge would make a chip ask again after every answer.
It is a plain class with its timers, visibility and sender passed in, so its rules are tested without a browser.

**D12. The application's own writes are caught at the project forge.** The composition root wraps `ProjectForge`. After `createIssue`, `closeIssue`, `createPullRequest`, `updatePullRequest`, `closePullRequest` or `squashMerge` succeeds, it starts an `after-write` read of that number. It does the same when the call on a known number fails with `unavailable`, because the write may have arrived. Labels and comments change nothing that is shown.
*Alternative:* a call in each writing module. Rejected: #46 adds more writers, and a forgotten call would go unnoticed. The wrapper names every port method, so a new method does not compile until somebody decides.
The forge items service itself gets the unwrapped forge.

**D13. A sent message is caught by its event.** The handler of `chat.message-posted` reads the user message's references and starts a `now` load without waiting for it. Because publishing waits for the handler, the read is registered before the orchestrator starts. The handler of `pull-request.checks-changed` works the same way, but nothing publishes that event until `ship-and-merge` (#46) is merged.

**D14. Evidence is loaded only when a request is opened or revised.** `EvidenceResolver` gains `load`, which returns the references that could not be checked. Reading and answering a request use the copies, so opening a dialog reads no forge, and an answer cannot fail because the forge is down. Unresolved references are reported before unavailable ones.

**D15. `ReferenceReader.resolve` can answer `unavailable`.** The composition root gives `read_item` a reader that loads issues and pull requests first. `ReferenceSearch` still satisfies the port for the other kinds.

**D16. Numbers have at most 9 digits.** This is the limit the orchestrator already uses, and it stays below GraphQL's 32-bit integer. A longer number is not looked up, and its chip has no link. Without the limit one such chip would fail the whole batch.

**Public contracts changed** (shapes in `plan.md`): `ForgePort`, `EventPayloads`, `ReferenceReader`, `EvidenceResolver`, `RequestErrorCode`, `ChatVersions`, the remote functions of `features/references`. All callers are in this repository.

## Risks / Trade-offs

- [GitHub may answer a read right after a write with the old state] → the next refresh of a visible chip corrects it within a minute.
- [An open request that cites an issue becomes `stale` when the issue changes on the forge] → this is the existing rule for evidence, now also true for issues. The user reads the request again.
- [An agent can wait up to 10 seconds in `read_item`] → only when the copy is absent or old and the forge is slow.
- [Many tabs each ask every minute] → running reads are shared and fresh copies are not read again, so a working forge sees one read per item and minute. A failed read stores nothing, so while the forge fails each tab and agent call tries again. If that ever strains a forge, a per-project pause after a failure is the next step.
- [One failing Gitea item fails the whole answer] → nothing is stored and the next minute tries again; storing part of an answer would hide the failure.
- [Conflicts with `ship-and-merge`] → additive lines in the port and the catalog; the compiler names the missing method and event cases.

## Migration Plan

The migration only creates two empty tables. Copies appear as items are shown. Going back to the previous version leaves unused tables and index rows of kinds `issue` and `pull-request`, which that version returns in searches without a prefix; nothing else reads them.
