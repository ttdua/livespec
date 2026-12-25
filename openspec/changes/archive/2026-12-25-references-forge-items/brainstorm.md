## Design Summary

**Problem.** A `#` chip or an Issue / PR card asks the forge for the repository's open items each time a screen renders. An item that is not in that list shows `not open`: closed and merged look the same, and an open item past the list's 10-page cap looks closed. Agents cannot read an issue or pull request reference at all, because nothing puts those kinds in the reference index.

**Goal.** Chips and cards show the real title and state (`open`, `closed`, `merged`), appear without waiting for the forge, and cost few forge requests.

### Load when shown, keep, refresh

The application keeps a copy of each issue and pull request that something has referred to. It never loads a whole repository.

| The copy is | The chip or card shows | Then |
|---|---|---|
| fresh (read less than 1 minute ago) | its title and state | nothing |
| older | its title and state, at once | it is read again in the background |
| absent | the stored label and the link, no state | it is read in the background |
| absent, and the forge has no such item | the stored label, the link and `not found` | it is tried again after 1 minute, when shown |

- When a read brings a new title or state, the chips and cards on screen update without a reload.
- While a screen with such chips stays open and visible, they are refreshed every minute. When nobody is looking, only the forced reads below happen.
- When the forge cannot be read, the last known title and state stay. An item never read keeps its label and link.
- An item that was deleted or moved on the forge keeps its last known state.
- The link is still built from the project's repository and the number.

### Forced reads

Some moments need the current state, so the application reads the item from the forge even when its copy is less than 1 minute old:

| Moment | Items read |
|---|---|
| The user sends a message | every issue and pull request chip in it |
| The application creates, edits, closes or merges an item on the forge, or learns that the checks of a pull request changed | that item |
| The user comes back to the application after opening a chip's or card's forge link | that item |

- Sending a message does not wait for the read, and a failed read never fails the message or the write that caused it.
- An agent that calls `read_item` while a forced read of that item is running gets the result of that read, so the orchestrator does not route a new message on an older copy.
- A forced read after a write never reuses a read that started before the write.
- `#12` typed without the picker stays plain text, as today, and forces nothing.

### Few requests

- The chips of one render are read from the local copies in one batch, as today.
- The items of a screen that are absent or old are refreshed with one request to the application, sent as a mutation. Showing a chip never writes.
- Each item is read once, however many chips or tabs ask for it at the same time, except for a forced read after a write.
- GitHub answers many numbers in one request. Gitea has no such read, so it takes one request per item, with a limit on how many run at once. Comments are not read.

### Agents and evidence

- `read_item` on an issue or pull request, and a request that cites one as evidence, read the item from the forge first when its copy is absent or old. When only an old copy is available because the forge cannot be read, the old copy is used.
- When there is no copy and the forge cannot be read, the answer says that the forge is unavailable. It does not say that the item is missing.
- An item's version goes up when its title, body or state changes. A repeated read that finds no difference changes nothing.

### Pickers

- The `#` picker is unchanged: it reads the forge directly, so it finds items that were never shown.
- `@` search and `search_project` return issues and pull requests only with the `is:` or `pr:` prefix, so that they do not push changes and requests out of the results. They find only items that have a copy.

### Existing requirements this change alters

- `ui-shell-dialogs`: *Forge reference chips* (`not open` becomes the real state), *References resolve in one batch* (no open items list per render), and the live data requirement that forbids polling: updates still arrive through the live stream, but an open screen asks for a refresh every minute.
- `ui-chat`: *Widgets* (Issue and PR cards also update while the chat is open).
- `references-search`: *Kind prefixes and short queries* (a search without a prefix leaves out issues and pull requests).
- `domain-contracts`: *ForgePort issues* (reading many items by number) and *Domain event catalog* (an event for a changed forge item).
- `forge-github` and `forge-gitea`: the issue reads gain the read by numbers.
- `mcp-server`: *Item reading tool* loads issues and pull requests.
- `requests`: *Evidence must resolve* separates an unavailable forge from a missing item.

*Forge references in the composer* and *Forge picker failures* (`ui-chat`) stay as they are.

### Out of scope

- Checks and review comments on PR cards (#234).
- Webhooks, and loading or polling a whole repository.
- What a Shaping receives from an issue or pull request: it keeps reading the full item from the forge.
- Removing copies when a project is deleted: they stay, like the project's other data.

## Alternatives Considered

### Alternative A: Load the whole repository, then poll for changes

- **Approach**: read every issue and pull request once in the background, then read what changed every 5 minutes.
- **Pros**: every chip has a state once the load ends; `@is:` finds every item.
- **Cons**: about 30 GitHub or 60 Gitea requests for a repository of 3 000 items before a chat with 3 chips is complete; polls when nobody is looking; stores items nobody refers to.
- **Why not chosen**: the goal is correct chips, and only items that are referred to need that. The `#` picker already searches the forge.

### Alternative B: Load open items, then follow changes

- **Approach**: as A, but start from the open items only.
- **Pros**: a light first load.
- **Cons**: an item closed before the feature was turned on has no state until somebody touches it on the forge.
- **Why not chosen**: that is the defect #231 describes.

### Alternative C: Webhooks

- **Approach**: the forge calls the application when an item changes.
- **Pros**: immediate updates without polling.
- **Cons**: the application runs on the user's machine, which a hosted forge cannot reach without a tunnel; missed calls still need a poll.
- **Why not chosen**: it cannot work alone in a local application.

## Agreed Approach

Load an item when it is shown, keep it, and refresh it while it is on screen. Compared with Alternative A, the cost follows what the user looks at instead of the size of the repository, and old chips are correct after one read.

The main cost is that a chip shown for the first time has no state until the background read ends. The stored label and the link are there from the start, so the chip is usable meanwhile.

## Key Decisions

Agreed with the user:

1. Items are loaded when shown, kept and refreshed; nothing is loaded ahead.
2. Chips are read in one batch. Absent and old items are refreshed with one mutation that carries the whole list.
3. GitHub items are read many at a time. Gitea items are read one by one, with a limit on parallel requests.
4. Issues and pull requests keep a version that goes up when their content changes.
5. The `#` picker keeps reading the forge.
6. Some moments force a read whatever the age of the copy; sending a message that mentions an item is one of them.

Added while writing this document, for the reviewer to check:

7. A copy is fresh for 1 minute, and a visible screen refreshes at the same interval.
8. `@` search and `search_project` need the `is:` or `pr:` prefix to return issues and pull requests.
9. An agent that reads an old copy triggers a new read first, not only when the copy is absent.
10. Evidence that cannot be checked because the forge is down refuses the request with that reason, instead of naming the reference as unresolved.
11. A number that the forge does not know shows `not found`, as livespec chips do.
12. The other two forced reads: after the application's own writes and check changes, and when the user comes back from an item's forge page.

## Open Questions

None that block this change. `ship-and-merge` (#46) also edits the forge port and the event catalog; whichever change merges second resolves small conflicts there.
