## Design Summary

Every item of a project (change, capability, requirement, scenario, unit, request, finding, document, forge issue or PR, worker session) can be referenced and found. Source: issue ttdua/livespec#27, [20-agents.md › References and search](../../../docs/design/workbench/20-agents.md#references-and-search), [01-workflow.md › 9. Messages and Inputs](../../../docs/design/workbench/01-workflow.md#9-messages-and-inputs). Scope, decisions and acceptance criteria are settled by the issue; the brainstorm only confirmed the design and settled how events reach the index.

- **Reference**: `{ kind, id, version }`. It can be parsed, formatted and encoded as a chip inside a message; agent messages and widgets use the same encoding, so anything an agent mentions can be opened.
- **Resolution**: resolving a reference returns the item's current content and says whether it changed since the referenced version, or that the item no longer exists.
- **Search**: a per-project fuzzy search over titles and text of every item. A kind prefix (`chg:`, `req:`, `u:`, ...) filters by kind. Results show kind, path, title and current state; open changes and recent items rank first. A query with a typo still finds the item.
- **Index freshness**: the index entry of an item is written in the same transaction as the item, driven by the domain events that transaction records; a rolled-back write leaves no index entry.
- **Ownership**: most item kinds belong to later changes (`durable-docs`, `change-lifecycle`, `units-and-evidence`, ...). This change ships the reference format, the index, the search and the resolution, plus the extension point through which each owning module describes its items. It is proven with fake item sources; no owning module is implemented here.

Living specs touched:
- `sqlite-store` › *Transaction helper with event collection*: this change **alters** it (additive): the helper gains a way to run registered in-transaction work on the recorded events before commit. Existing behaviour (events returned after commit, rollback discards everything) stays.
- `domain-contracts` › *Domain event catalog*: reused as is; no event is added.
- `composition-root` › *Composition root*: the new module and its migrations are wired there, as for other modules.

## Alternatives Considered

### Alternative A: Projector hook in the store transaction helper (chosen)
- **Approach**: the transaction helper runs registered projectors on the events recorded by the unit, inside the transaction, before commit. The references module registers one; owning modules plug item sources into it.
- **Pros**: no service can forget to index; truly "fed by domain events"; same-transaction guarantee by construction.
- **Cons**: modifies a merged `sqlite-store` requirement (additive).
- **Why chosen**: the only option that makes the acceptance criterion hold for every future module without per-service discipline.

### Alternative B: Explicit index call in each service
- **Approach**: the references module exports a function each service calls with its unit and recorded events before leaving the transaction.
- **Pros**: no change to `sqlite-store`.
- **Cons**: easy to forget; correctness depends on review and contract tests in every owning module.
- **Why not chosen**: weaker guarantee than A for the same amount of work.

### Alternative C: SQLite triggers on owning modules' tables
- **Approach**: triggers copy rows of other modules' tables into the index.
- **Pros**: zero application code per write.
- **Cons**: couples the index to schemas that do not exist yet; text extraction (markdown, paths, state) is awkward in SQL; not event driven.
- **Why not chosen**: breaks module boundaries and the design's "fed by domain events".

Subscribing to the `EventBus` was ruled out: services publish after commit, so it cannot meet the same-transaction criterion.

## Agreed Approach

Alternative A, approved by the user: extend the store's transaction helper with in-transaction projectors; a new references module owns the reference format, the index, fuzzy search and resolution, and exposes an item-source extension point for owning modules. Fakes stand in for item kinds owned by later changes.

## Key Decisions

- Same-transaction indexing goes through a projector hook in the store's transaction helper (user choice, Alternative A).
- The `sqlite-store` transaction-helper requirement is modified additively; no existing scenario changes meaning.
- Events stay id-only; item content is read by the owning module's item source inside the transaction (no catalog change).
- Typo tolerance must hold even when a query shares no exact substring with the title (proposed by the agent, confirmed with the design).
- No item kind owned by another change is implemented here; their sources arrive with those changes.

## Open Questions

None.
