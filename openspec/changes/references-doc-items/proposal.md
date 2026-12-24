## Why

The chat's `@` search and every reference chip read one index, and durable docs are not in it. A user cannot point at a requirement, a scenario or a decision by searching for it, and a chip of a spec item says `not found` although its dialog opens. Agents and requests that cite a requirement as evidence are told it is missing. Indexing the living docs lets users and agents name the exact spec item they mean and see its current state.

## What Changes

- Living capabilities, requirements, scenarios, product, constraints, decisions and glossary terms become reference items, found by `@` search and resolved by chips.
- A scenario is referenced through its requirement and its name, and carries the requirement's version. Its chip opens the requirement's dialog.

**Merge events**
- From: applying a delta publishes its `doc.version-created` events after commit only.
- To: the events are also recorded in the merge transaction, so the index commits or rolls back with the docs. They are returned and published as before.
- Reason: the reference index must change in the same transaction as the items.
- Impact: non-breaking for consumers of the events. `DocsTx` gains one operation, so each `DocsRepository` implementation changes.

**Chip prefilled from a spec dialog**
- From: the chip always references version 1.
- To: the chip references the version the dialog shows.
- Reason: once spec items are indexed, a version 1 chip of a requirement at version 3 would say `changed` as soon as it is sent.
- Impact: non-breaking.

**Scenario source of a Shaping** (added in iteration 2, after merging #391)
- From: a Shaping's scenario source always shows `Scenario` alone, because living scenarios have no id.
- To: it shows the scenario's name and opens its requirement's dialog.
- Reason: this change gives living scenarios a reference id, so the old reason no longer holds.
- Impact: non-breaking.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `durable-docs`: *Apply on merge* records its version events in the merge transaction; new requirements define the durable docs reference items.
- `composition-root`: *Composition root* attaches the durable docs item source to the references projector.
- `ui-chat`: *Composer prefilled from the dialog below* states the version of the prefilled chip; a new requirement covers choosing spec items in the picker.
- `ui-shell-dialogs`: *Interactive references* states that a scenario chip opens its requirement's dialog; *Two-panel dialog layout* shows a living scenario source by its name.

## Impact

- Code: `packages/durable-docs` (repository port, apply, item source, two new package entries), `apps/web` composition root, `features/references`, `features/specs`, `features/dialogs`, `features/chat` and `features/timelines`.
- Dependencies: `@livespec/durable-docs` depends on `@livespec/references` (workspace). No external dependency and no database migration.
- Behaviour elsewhere: request evidence and review fix evidence that cite a living spec item now resolve.
- Tests: recorded browser tests that show a spec chip may need a new recording, because the chip now shows its kind and state.
- Not included: draft deltas, a backfill of docs merged earlier, proposal and design documents of a change, and the prefilled version of request, change and unit chips.
