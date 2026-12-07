## Design Summary

Issue ttdua/livespec#20 settles scope, decisions and acceptance criteria, and lists no open questions. This brainstorm confirms that design and records the calls needed to build it. Design sources: `01-workflow.md` § 11 (Durable docs), `10-user-and-web-ui.md` § Durable docs (project knowledge), decision D3 (superseded: SQLite is the source of truth, `specs/` is an export), and the pi-livespec `spec-formats` and `spec-validation` specs as the format reference.

**Why.** Agents must never write `specs/` files by hand. They write structured records through livespec tools, so a malformed spec cannot reach the repository, and the PR still shows a readable spec diff because the application renders the records into `specs/`. This change provides the domain and storage that later changes build on: `specs-export` #30 (commits the rendering), `mcp-tools-change` #40 (`edit_spec_delta` tool), `spec-init` #48 (starting records), `ui-review-shaping-define` #53 and `ui-specs-view` #57 (screens).

**What gets built.**

1. **Records** per project, each versioned: capability (name, purpose, owned paths, requirements with scenarios of WHEN and THEN lines), product (free text), constraints (free text), glossary term (term, definition) and decision (number, title, body, status). Every accepted edit creates a new version of the item; old versions stay readable.
2. **Draft delta** per change: a list of operations (add, change or remove an item) on the same item kinds. Each operation records the version of the item it was written against (none for an add).
3. **Validator**: a requirement text contains SHALL or MUST and has at least one scenario; requirement names are unique within a capability (capability names, glossary terms and decision numbers are unique within a project); each glossary term has a non-empty definition. Validation runs on the living docs with a delta applied, so an agent learns at write time that its delta would break the docs.
4. **Deterministic renderer**: living docs, optionally with one change's delta applied, become a set of `specs/` files (path to bytes). The same records always give the same bytes. Writing the files to a branch is not this change (`specs-export`).
5. **Spec locks** under the project's `specConcurrency` setting:
   - `lock` (default): the first delta write for an item takes its lock for that change; a write by another change for a locked item is refused with the holder named; locks are released when the change is merged or abandoned. Granularity: one requirement with its scenarios; the whole capability for a rename or removal; one glossary term; one decision; the whole product doc; the whole constraints doc. Adding a new requirement locks only the new item.
   - `detect`: no locks; when the change's delta is applied, any item whose current version is newer than the recorded base version is reported as a conflict.
6. **Apply on merge**: applying a change's delta produces the new versions of the touched items in one transaction and clears the delta.

**Goals.** The four acceptance criteria of the issue: identical bytes on a second render; a second change writing a locked item is refused with the holder named; a moved base version is reported as a conflict in `detect` mode; a requirement without a scenario fails validation.

**Non-goals.** Committing the rendering to a branch (`specs-export`), the MCP tool surface (`mcp-tools-change`), creating the starting records on project add (`spec-init`), the Specs view and review screens (UI changes), editing the `specConcurrency` setting (`project-settings`), moving a change to `blocked` (change lifecycle owns change status; this change returns the refusal or conflict as a value the caller acts on), the author worker that proposes a merged delta after a conflict, and parsing existing `specs/` files back into records.

**Anti-goals.** Any byte of the rendering depending on insertion time, map order, locale or platform line endings; a lock silently overwritten; a delta applied over a moved base in `detect` mode without a conflict.

## Alternatives Considered

### Alternative A: Records with whole-item snapshots per version (chosen)
- **Approach**: each item kind is stored as one row per version holding the full item content; the living docs are the newest version of each item that is not removed. A delta operation carries the full new content of the item plus its base version.
- **Pros**: reading the living docs and rendering are plain queries; history per item is a list of snapshots; conflict detection is a version comparison; matches the lock granularity (a requirement with its scenarios is one item).
- **Cons**: storing a full requirement for every edit duplicates text (small: specs are kilobytes).
- **Why chosen**: simplest model that satisfies all six scope items and the four acceptance criteria.

### Alternative B: Event-sourced operations
- **Approach**: store only the stream of applied operations and rebuild the living docs by replaying them.
- **Pros**: complete audit trail by construction.
- **Cons**: every read and render replays history; snapshots would be needed anyway; harder to keep the rendering deterministic across operation schema changes.
- **Why not chosen**: costlier with no requirement asking for operation-level history.

### Alternative C: Markdown documents as the stored record
- **Approach**: store each `specs/` file text versioned, and validate by parsing.
- **Pros**: rendering is trivial.
- **Cons**: contradicts D3 (no parse step trusted for state); requirement-level locks would need parsing on every write.
- **Why not chosen**: rejected by the settled design.

## Agreed Approach

Alternative A: versioned whole-item snapshots in SQLite, a per-change draft delta of item operations with base versions, a pure validator and renderer over the domain model, and spec locks held per item key. It is the only option consistent with D3 and the lock granularity of the design.

## Key Decisions

Settled by the issue (not reopened): the record kinds, delta operations with base versions, validation rules, deterministic rendering, `lock` and `detect` modes with their lock granularity and default, and apply on merge.

My calls (correct them at the gate if wrong):

1. **Validator severities.** Every rule in the issue is an error that fails validation, including a requirement without SHALL or MUST (pi-livespec reports that one as a warning; the issue lists it as a rule, so it fails here).
2. **"Glossary terms defined"** means each glossary term has a non-empty definition and appears once per project.
3. **Rendered layout** follows the pi-livespec formats: `specs/<capability>/spec.md` (front matter `paths`, Purpose, Requirements, Scenarios), `specs/product.md`, `specs/constraints.md`, `specs/glossary.md` (terms sorted A to Z), `specs/decisions/NNNN-<slug>.md` (front matter `status`, `superseded_by`). Decision status is `accepted` or `superseded`, and a superseded decision names its successor. Decisions are never removed, only superseded. LF line endings, UTF-8, one trailing newline.
4. **Ordering** in the rendering is explicit: capabilities, glossary terms by code-point order of name, decisions by number, requirements and scenarios in their stored position (added items go last unless a position is given).
5. **Capability edits outside rename and removal** (purpose, paths) lock the capability header item only; a rename or removal needs the whole capability, so it is refused while any requirement of that capability is locked by another change, and the reverse.
6. **`detect` conflicts** are reported both on demand (a query a caller can run before merge) and by apply, which refuses to apply a delta with conflicts and writes nothing.
7. **Lock release and apply** are service operations that the change lifecycle calls on merge and on abandon; this change does not subscribe to change events.
8. **Project setting.** `specConcurrency` is read through a small port with a fixed `lock` default until `project-settings` lands.
9. **Events.** Each new version emits the existing `doc.version-created` event from domain-contracts.

## Open Questions

None. The issue lists none, and the calls above have reasonable defaults.
