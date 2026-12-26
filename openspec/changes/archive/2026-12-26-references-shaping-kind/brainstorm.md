## Design Summary

**Intent.** Users and the orchestrator can name a Shaping the same way they name a change: find it with `@`, send a message to it, and chat about the one that is open (issue #232). The reference kind and its index arrived with #195, the Shaping dialog with #56. This change closes the remaining gaps.

**What the user sees.**

- **`@` search.** Typing `@rate` or `@sh:rate` offers the Shaping `Rate limits`; choosing it puts its chip in the composer. This works today, but no scenario or journey protects it.
- **`Add to Shaping…`.** The step gets a search box above the list.
  - Empty box: every open Shaping, as today.
  - With text: the open Shapings that the reference search finds. It tolerates typos and also matches the titles of source issues and the claims of findings.
  - No match, or no open Shaping: `No open Shaping`.
- **Prefilled chip.** Opening the chat from a Shaping or change dialog prefills a chip of that item at the version the dialog shows. Today the chip always says version 1.

**Why the version matters.** A Shaping's version rises with each added source, recorded related issue and recorded finding; a change's version rises with each stored change of its state or fields. A version 1 chip of an item that has moved on therefore resolves as `changed` as soon as it is sent, for the user and for an agent that reads the item. After this change, `changed` means that the item changed after the version the user was looking at. This was found by reading the code and has not been reproduced yet; the journey must fail before the fix.

**For the orchestrator.** Routing targets are read by the shared reference parser, so a target is valid exactly when the reference is valid and names a change or a Shaping. The one difference: a target whose version is too large to be a safe integer is now refused.

**Existing requirements involved.**

- `ui-chat`:
  - *Composer prefilled from the dialog below* is **altered**: the chip of a change or Shaping also references the version the dialog shows.
  - *Redirect a message* is **altered**: `Add to Shaping…` offers a search.
  - *Livespec references in the composer* gains a scenario for Shapings; its rule does not change.
- `references-search`: *Reference parsing*, *Fuzzy search*, *Kind prefixes and short queries* and *Search ranking* apply unchanged.
- `shaping`: *Shaping reference items* defines the version of a Shaping and applies unchanged.
- `orchestrator`: *User redirect* and the routing requirements apply unchanged.

## Alternatives Considered

### Alternative A: Search through the reference index
- **Approach**: text typed in `Add to Shaping…` searches the project's Shapings in the reference index, and only the open ones are shown.
- **Pros**: tolerates typos; finds a Shaping by its issues and findings; behaves like `Send to change…`.
- **Cons**: a Shaping stored before #195 is found by text only after its next event. It stays in the list of the empty box.

### Alternative B: Filter the loaded titles in the page
- **Approach**: the text filters the titles of the open Shapings the chat already holds.
- **Pros**: no search request; covers every open Shaping, old ones included.
- **Cons**: no typo tolerance and no match on issues or findings; a second matching rule beside the reference search.
- **Why not chosen**: two steps of the same menu would search differently.

### Alternative C: Keep the plain list
- **Approach**: leave `Add to Shaping…` as it is.
- **Pros**: no work.
- **Cons**: the user has to scan the list when many Shapings are open.
- **Why not chosen**: issue #232 asks for the search.

## Agreed Approach

Alternative A, with the full list of open Shapings while the box is empty. One matching rule serves the whole chat, and the full list keeps older Shapings reachable without a backfill.

## Key Decisions

Approved by the user:

1. `Add to Shaping…` searches the reference index, and an empty box lists every open Shaping.
2. The prefilled chip carries the version the dialog shows, for Shapings and for changes. Both have the same cause.
3. Routing targets use the shared reference parser and accept only changes and Shapings.
4. Every new scenario has a journey with its recorded cache.

Proposed here, to check while reading:

5. When the item moves on while its dialog is open, the chip keeps the version the user was looking at. A chip that then reads `changed` is correct.
6. A box holding only spaces counts as empty.
7. The search returns at most 20 matches before closed Shapings are dropped, as in `Send to change…`. Open Shapings rank first within a match tier, so this matters only for a text that matches more than 20 Shapings; typing more narrows it.

**Out of scope.**

- Backfilling Shapings stored before #195 into the index.
- Thread labels and `Running now` rows, which keep the Shaping label.
- The Shaping's title in the routing line, which stays `→ Shaping`.
- The version of issue and pull request chips (#405), and of request and unit chips: neither kind has a dialog the chat can open from yet. The change that adds the request dialog (#249) has to set its version.

## Open Questions

None.
