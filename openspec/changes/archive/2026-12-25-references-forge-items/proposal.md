## Why

A `#` chip or an Issue / PR card asks the forge for the repository's open items at every render. An item outside that list shows `not open`, so closed and merged look the same, and an open item past the list's 10-page cap looks closed. Agents cannot resolve an issue or pull request reference at all, because nothing feeds those kinds into the reference index. Keeping a copy of each item that is referred to, and refreshing it while it is looked at, gives the real state at once and costs few forge requests.

## What Changes

**Chips and cards of issues and pull requests**
- From: one open items list per render; `not open` for everything else.
- To: the stored copy's title and state (`open`, `closed`, `merged`), at once; absent or old copies are read in the background and the screen updates.
- Reason: the state shown today is wrong for closed, merged and capped items.
- Impact: non-breaking; `not open` disappears from the UI.

**Refreshing**
- From: nothing is refreshed after the first render.
- To: a visible screen asks for a refresh every minute with one mutation. Sending a message, the application's own forge writes, a change of a pull request's checks, and coming back from an item's forge page force a read.
- Reason: a copy must not stay old while somebody looks at it or has just acted on it.
- Impact: an exception to the rule that the UI never polls.

**Reading many items**
- From: `ForgePort` reads one issue or pull request at a time, with its comments.
- To: `getItems` reads many by number without comments: one GraphQL request per 50 numbers on GitHub, one REST request per item on Gitea.
- Impact: additive; every `ForgePort` implementation gains a method.

**Agents and evidence**
- From: an issue or pull request reference is always `missing`.
- To: `read_item` and the evidence check load the item first. A forge that cannot be read is reported as such, not as a missing item.
- Impact: requests gain the refusal `evidence-unavailable`.

**Search**
- `@` search and `search_project` return issues and pull requests only with the `is:` or `pr:` prefix.

## Capabilities

### New Capabilities

- `forge-items`: stored copies of issues and pull requests, their versions, freshness, shared and forced reads, and their item source for the reference index.

### Modified Capabilities

- `domain-contracts`: `ForgePort` reads many items by number; new event `forge-item.changed`.
- `forge-github`: reads items by number through GraphQL.
- `forge-gitea`: reads items by number through REST.
- `references-search`: a search without a kind prefix leaves out issues and pull requests.
- `mcp-server`: `read_item` loads issues and pull requests and can answer `unavailable`.
- `requests`: evidence that cannot be checked is refused with its own code.
- `composition-root`: wiring of the forge items service, its triggers and the watched project forge.
- `ui-shell-dialogs`: content, batching and refreshing of forge chips; the polling exception.
- `ui-chat`: forge chips and cards follow changed items; request counts.
- `ui-timelines`: the request budget of a dialog allows the refresh of its forge chips (added when `main` was merged).

## Impact

- **Packages:** new `@livespec/forge-items`; `contracts`, `forge`, `references`, `mcp`, `requests`, `orchestrator` and `usage` (event switches), `apps/web`.
- **Database:** one additive migration with two tables.
- **Dependencies:** no third-party dependency added.
- **Recorded fixtures:** the GitHub and Gitea contract cassettes are recorded again. The GitHub recording writes to the sandbox repository `ttdua/livespec-forge-sandbox`. Browser test recordings that show forge chips are recorded again.
- **Other changes:** `ship-and-merge` (#46) edits the same port and event catalog. Whichever merges second resolves the conflict and adds its new port method to the watched project forge. `ui-chat-rich-widgets` (#234) can build on the stored copies.
