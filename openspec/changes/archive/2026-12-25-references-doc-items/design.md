## Context

`brainstorm.md` holds the agreed behaviour. This document covers how to build it.

Constraints found in the code:

- The references projector sees only events recorded with `uow.recordEvent` inside `transact`. `createDocsRepository` never records one; the service publishes on the bus after commit.
- Projectors run after the unit's work, so an item source reads the state after the whole merge, for every event of it.
- A reference id has 1 to 200 characters and no whitespace. Scenario names have spaces and no length limit.
- The root entry of `@livespec/durable-docs` is imported by client code (`features/specs/domain/*`), so it must not gain a `node:crypto` import.
- `dialogOf` runs in the browser and must find the requirement of a scenario reference.
- `ItemView.version` is an opaque digest for staleness, not the item's version number.

## Goals / Non-Goals

**Goals:**
- The index and the docs change in one transaction.
- One definition of each reference id format, shared by the index and the web app.

**Non-Goals:**
- Recording `doc.delta-changed` and `doc.locks-changed` in their transactions: no projector reads them.
- A general outbox for durable docs events.

## Decisions

### D1. `DocsTx` gets `recordEvent` (public)

`applyOnMerge` records each `doc.version-created` event through the transaction it already has. The SQLite repository forwards to `uow.recordEvent`; the in-memory repository keeps the events of committed transactions. Returning and publishing the events stays as it is.

- **Alternative: the repository derives events in `insertVersion`.** Event ids and times come from the service's ports, so the repository would need both.
- **Alternative: a second transaction that indexes after the merge.** It can be lost when the app stops in between.

### D2. The item source lives in `@livespec/durable-docs/server` (public)

`docItemSource` handles `doc.version-created`. Other modules export their source from the root entry, but here the root is reached by client code and the source needs a hash. A new `./server` entry keeps the root as it is.

The mapping from an item to its index operations is a pure function; the source only reads. For one event it reads the item's versions, then:

| Item | Extra read | Operations |
|---|---|---|
| Capability, new or name unchanged | none | upsert |
| Capability renamed | the project's living docs and the versions of its requirements, one query each | upsert, plus every living requirement of it with its scenarios |
| Requirement | versions of its capability, for the name | upsert, its scenarios, and removal of scenarios the previous version had and this one lacks |
| Other kinds | none | upsert |
| Any removed version | none | removal; for a requirement also its scenarios |

A merge that removes a capability already creates a removed version, and so an event, for each of its requirements. The source needs no cascade of its own.

The indexed update time is the creation time of the item's own version, not the event's time. A capability rename therefore rewrites the path of its requirements and leaves their version and rank alone.

- **Alternative: read the living docs for every event.** Simpler, but a merge of N items would read all docs N times.

### D3. A scenario id is `<requirement id>:<digest of the name>` (public)

The digest is the first 16 hexadecimal characters of the SHA-256 of the name. It fits the id limit whatever the name, and the browser can find the requirement by cutting at the last `:` without hashing.

- **Alternative: the encoded name.** Breaks the 200 character limit for long names.
- **Alternative: the scenario's position.** Inserting a scenario would silently move references to another one.

Two scenarios of one requirement with the same name give one item, from the first of them.

### D4. Id formats live in `@livespec/durable-docs/references` (public)

This entry has no runtime import, like `@livespec/projects/retention`. It holds the document types (`product`, `constraints`, `decision`, `term`), the document id format `<type>:<item id>` that `reference-of.ts` already uses, and the function that finds the requirement of a scenario id (`undefined` when the id names none, so such a chip opens nothing). A chip of a renamed scenario says `not found` and still opens its requirement. `referenceOf` and `dialogOf` use it instead of their own table, so the index and the web app cannot drift apart.

### D5. One title function

`itemTitle` moves from `features/specs/server/spec-item.ts` to the domain of `durable-docs` as `docItemTitle`. A chip and the dialog it opens then always show the same title.

### D6. The dialog view carries the item's version number

`ItemView` gets an optional `itemVersion`. The spec dialogs set it; `referenceOf(ref, version)` uses it, and falls back to 1 for a dialog without one, as today. The chip references what the user sees in the dialog, even when the dialog is stale.

- **Alternative: resolve the current version on the server when sending.** It would hide that the item changed after the user read it.

### D7. Tests

Package tests run the real projector on SQLite, as `packages/shapings/tests/server/item-source.test.ts` does. One composition test merges a delta through the wired service. The user-facing scenarios get journeys on the existing `seedSpecs` data, with no new seed function.

### D8. The server names the scenario sources of a Shaping

Added in iteration 2. `features/timelines/domain` reaches the browser, so it cannot hash scenario names. `readShapingSurroundings`, which already reads the living docs when a source names a spec item, builds a map from scenario reference id to scenario name with `scenarioReferenceId` and passes it on as a value. The docs are read for a scenario source too.

- **Alternative: show the source as a chip resolved by the index.** The other spec sources of the panel are named from the living docs; one kind that loads differently would make the group change after it is shown.

## Risks / Trade-offs

- [An error in the item source now makes a merge fail] → This is the specified behaviour of the projector. The source only throws on corrupt rows, which already make reads of the docs fail.
- [Docs merged before this change are not indexed] → No production flow writes durable docs yet; development data is indexed again when seeded in a new project. A later need is covered by a reconcile at start (rule R8).
- [Recorded browser tests go stale because spec chips now show a kind and a state] → The last task replays both groups and records what changed.
- [Other open changes may also modify the requirement "Composition root"] → Whichever change syncs second copies the requirement again from the living spec.
- [Editing a requirement marks chips of its unchanged scenarios `changed`] → Accepted in the brainstorm: the requirement is the unit of versions.
