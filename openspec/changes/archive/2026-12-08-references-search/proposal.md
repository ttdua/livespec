## Why

The chat's `@` picker, agent read tools and widgets all need to point at any project item and find it again later, even after it changed. No shared reference format or search exists yet, and `mcp-tools-shaping` (#39) and `ui-chat` (#52) are blocked on it. Building it now, on the merged store and contracts, gives every later module one place to register its items so they become searchable and referenceable the moment they are written.

## What Changes

- New package `@livespec/references`:
  - Reference value `{ kind, id, version }` with parse, format and chip encoding inside message text, plus extraction of all chips from a message.
  - Per-project search index (SQLite FTS5, trigram tokenizer) over title, path and text of every item, with kind, state, open flag and last update.
  - Fuzzy search: kind prefixes (`chg:`, `req:`, `u:`, ...), typo-tolerant title scoring, open and recent items ranked first.
  - Resolution of a reference to the item's current indexed snapshot, reporting whether it changed since the referenced version or no longer exists.
  - An item-source extension point: an owning module maps the domain events it records to index updates, read inside the same transaction.
- `@livespec/store`: the transaction helper runs projectors attached to the database handle on the unit's recorded events, inside the transaction, before commit.
- Composition root: applies the references migrations, attaches the references projector to the store and binds the reference search service.
- No item source for kinds owned by later changes is implemented; tests use fake sources.

## Capabilities

### New Capabilities
- `references-search`: reference format and chips, search index fed by domain events in the same transaction, fuzzy search with kind prefixes and ranking, resolution with change detection.

### Modified Capabilities
- `sqlite-store`: adds in-transaction projectors to the transaction helper; existing requirements keep their meaning.
- `composition-root`: the composition root also migrates the references tables, attaches the references projector and binds the reference search service.

## Impact

- New: `packages/references` (domain, store, server), workspace entry in `bun.lock`.
- Changed: `packages/store/src/transaction.ts` and its public API (`attachProjectors`, `Projector`), `apps/web/src/lib/server/composition/{compose,wire,tokens}.ts` and their tests.
- No new third-party dependency: FTS5 with the trigram tokenizer ships with Bun's SQLite (3.43); fuzzy scoring is in-house.
- No domain event is added; no existing table changes.
