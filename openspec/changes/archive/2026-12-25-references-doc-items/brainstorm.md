## Design Summary

**Intent.** Users and agents need to point at the exact spec item they are talking about. Today the `@` search finds no durable docs item, and a chip of one shows `not found`. This change (issue #233) indexes the living docs, so they are found by `@` search and their chips show their current title and state.

**What is indexed.** Living docs only, updated in the same transaction as the merge that creates the new versions. A merge that rolls back leaves the index unchanged.

| Item | Reference kind | Title | Path | State |
|---|---|---|---|---|
| Capability | `capability` | name | empty | `living` |
| Requirement | `requirement` | name | `rate-limit` | `living` |
| Scenario | `scenario` | name | `rate-limit › Per-IP cap` | `living` |
| Product, constraints | `document` | `Product`, `Constraints` | document type | `living` |
| Decision | `document` | `2. Use SQLite` | document type | `accepted` or `superseded` |
| Glossary term | `document` | term | document type | `living` |

The searchable text is the item's content: a capability's purpose and owned paths, a requirement's text, a scenario's WHEN and THEN lines, and the text, body or definition of a document.

**What the user sees.**

- `@per-ip` lists the requirement; `@req:`, `@cap:`, `@sc:` and `@doc:` filter by kind.
- A chip opens the item's spec dialog. A scenario chip opens the dialog of its requirement.
- A chip says `changed` when the item has a newer version than the one referenced.
- A removed item or scenario leaves the index; its chip shows its stored label and `not found`.
- Renaming a capability updates the path of its requirements and scenarios.
- A superseded decision counts as closed, so it ranks after open items of the same match tier.
- The chip prefilled in the chat from a spec dialog carries the item's current version, so it does not say `changed` as soon as it is sent.

**Existing requirements involved.**

- `references-search`: *Item sources*, *Index updated in the same transaction*, *Search ranking* and *Reference resolution* apply unchanged.
- `durable-docs`: *Apply on merge* is **altered**. Its `doc.version-created` events are also recorded in the merge transaction; they are still returned and published after commit as today. *Item versions* and *Stable item identity* are unchanged.
- `ui-chat`: *Composer prefilled from the dialog below* is **altered** to state the version of the prefilled chip.
- `ui-shell-dialogs`: *Interactive references* is **altered** to state which dialog a scenario chip opens. *Reference chip content* applies unchanged.
- `composition-root`: gains the wiring of the durable docs item source.

**Side effect.** Request evidence and review fix evidence that cite a requirement, capability, scenario or document resolve through the same index. Such evidence is reported missing today and will resolve once the item is living.

## Alternatives Considered

### Alternative A: Scenario identified by its requirement and name
- **Approach**: a scenario reference is derived from the requirement's id and the scenario's name, and takes the requirement's version.
- **Pros**: no change to the docs schema or content contract; matches the domain, where the requirement is the unit of versions and locks; a reference never silently points at another scenario.
- **Cons**: renaming a scenario breaks its old chips (`not found`); any edit of the requirement marks chips of all its scenarios `changed`.

### Alternative B: Stable scenario ids in durable docs
- **Approach**: every scenario gets its own id, stored in the requirement's content.
- **Pros**: chips survive a scenario rename.
- **Cons**: changes the content contract; every writer of a delta (#40, #48) must preserve the ids.
- **Why not chosen**: a contract cost on every writer for the sake of rename-proof chips.

### Alternative C: No scenario items
- **Approach**: scenario content is only part of the requirement's searchable text.
- **Pros**: the smallest index.
- **Cons**: `sc:` always returns nothing and a scenario cannot be referenced.
- **Why not chosen**: issue #233 asks for scenarios as references.

### Alternative D: Index from the event bus after commit
- **Approach**: a bus handler updates the index when `doc.version-created` is published.
- **Pros**: no change to `durable-docs`.
- **Cons**: the index can miss a merge when the app stops between commit and publish.
- **Why not chosen**: breaks *Index updated in the same transaction* and rule R8 of `30-platform.md`.

## Agreed Approach

Alternative A, with the index updated inside the merge transaction. It delivers every kind the issue names, keeps the index consistent with the docs, and leaves the docs schema and content contract as they are.

## Key Decisions

Approved by the user:

1. A scenario reference is derived from its requirement's id and its name, and carries the requirement's version.
2. Only living docs are indexed. An item added by a draft delta has no version yet, and spec dialogs open living items only.
3. The index is updated in the merge transaction, not from the bus.
4. States are `living`, or `accepted` and `superseded` for decisions; superseded decisions rank as closed.
5. Removed items and scenarios leave the index.
6. A scenario chip opens its requirement's dialog.
7. A chip prefilled from a spec dialog carries the item's current version.

Proposed here, to check while reading:

8. A capability's path is empty and its owned paths are searchable text. A document's path is its type (`product`, `constraints`, `decision`, `term`), because the kind `document` alone does not tell a decision from a term.
9. Updating a path after a capability rename does not change the version or update time of the requirements, so they do not become `changed` or jump up in the results.
10. The docs validator accepts two scenarios with the same name in one requirement. They share one reference, which shows the first of them. Refusing such names would be a new docs rule and is not part of this change.

**Out of scope.**

- Indexing drafts.
- Backfilling docs merged before this change: no production flow writes durable docs yet; only the dev fixture does.
- Indexing a change's proposal and design documents.
- The prefilled version of request, change and unit chips.

## Open Questions

None.
