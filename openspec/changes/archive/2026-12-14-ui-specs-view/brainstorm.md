## Design Summary

The Specs view (`/projects/<id>/specs`, issue ttdua/livespec#57) replaces the placeholder that `ui-shell-dialogs` left in the project navigation (requirement "Project navigation": each view shows a placeholder until its own change fills it). It shows the project's living durable docs so the user can read what the product currently specifies and see which started changes are editing which item.

**What the user sees**

- **Capabilities**: one row per capability with its name, purpose, number of requirements and "being changed by <change>" badges.
- **Product** and **Constraints**: a row each when present.
- **Glossary**: a table of terms and definitions with a search box that filters by term or definition.
- **Decisions**: a list with number, title, status (`accepted` / `superseded`) and, when superseded, the successor.
- Every item opens its own dialog in the shared two-panel dialog stack (`ui-shell-dialogs`): capability, requirement, product, constraints, glossary term, decision.
  - A capability dialog shows purpose, owned paths and its requirements (related group), plus its change history.
  - A requirement dialog shows its text and scenarios (WHEN/THEN), its capability (related group) and its history.
  - A decision dialog shows its body and status, with `Supersedes` / `Superseded by` related groups.
  - Product, constraints and glossary term dialogs show their text and history.
- **History** lists the versions of the item, each naming the change that produced it; it loads when the dialog opens, not with the list.
- **Capability history includes its requirements** (agreed): the history of a capability lists the versions of the capability itself and of every requirement it has, because the user reads "which changes touched this capability" as including its requirements.

**"Being changed by <change>" badges**

- An item shows a badge for each started change that has a draft delta operation or holds a lock on it, named by the change's name.
- A whole-capability lock (rename or removal) shows on the capability and on every one of its requirements.
- A requirement being added by a change (not yet living) shows its change's badge on the parent capability.
- Badges reflect the current locks and deltas and update live.

**Live**

While the view is open, it updates without reload when a delta, a lock or a living version changes in the project. An open item dialog shows the existing "Content changed" banner when its item changes.

**Goals**: read the living docs per kind; open each item in a dialog; see who is changing what, live; a fixed number of requests whatever the number of items.

**Non-goals**: editing docs from the UI (agents write deltas through tools); showing a change's delta content or preview (review screens own that); a `change` dialog kind (owned by a later UI change; badges and history name the change as text).

**Anti-goals**: one request per item or per change to build badges; streaming full payloads over the live query.

**Existing requirements involved**

- `ui-shell-dialogs`: Project navigation (the placeholder is replaced), Two-panel dialog layout, Dialog kinds are registered, Live data over SSE, Content changed banner, Remote functions follow the platform rules, Dialog requests do not grow with related rows. Behaviour is reused, not altered.
- `durable-docs`: Item versions (history), Draft delta and Lock lifetime (`doc.delta-changed`, `doc.locks-changed`), Apply on merge (`doc.version-created`), Open deltas read. **This change alters `durable-docs`** by adding a batch history read for several items in one store query, needed for the capability history without one call per requirement.
- `user-journeys`: Journeys cover user scenarios and Rule for later changes: one journey per user scenario, cache committed in the same PR; seeding only through the dev fixture.

## Alternatives Considered

### Alternative A: Capability history = capability item only
- **Approach**: the capability dialog lists only the versions of the capability record (purpose, paths, rename).
- **Pros**: no change to `durable-docs`.
- **Cons**: the history is almost always empty, since most changes only touch requirements; does not answer the user's question.
- **Why not chosen**: misses the intent of "history of changes that touched each" capability.

### Alternative B: Capability history from per-requirement `history` calls
- **Approach**: the capability dialog calls the existing single-item `history` once per requirement.
- **Pros**: no new service method.
- **Cons**: requests and service calls grow with the number of requirements, breaking the platform rule (`30-platform.md` §1b) and the "requests do not grow" requirement.
- **Why not chosen**: violates a decided platform rule.

### Alternative C: Batch history read (chosen)
- **Approach**: add a batch history read to `durable-docs` (one store query for several item ids) and use it for the capability dialog.
- **Pros**: complete history at a fixed cost; matches the batch-read rule.
- **Cons**: a small delta on the `durable-docs` spec and package API.

## Agreed Approach

Alternative C, together with the view, dialogs, badges and live behaviour above. The user approved the proposal as stated.

## Key Decisions

- Capability history includes the versions of its requirements, through a new batch history read in `durable-docs` (user-approved).
- Badges and history name changes by text; no `change` dialog kind and no change rows in related panels in this change.
- Glossary search filters the list already loaded, with no extra request.
- Whole-capability locks propagate to its requirements' badges; pending requirement adds badge their capability.
- Journeys seed the docs, a started change with a delta and a lock through a new dev fixture command.

## Open Questions

None.
