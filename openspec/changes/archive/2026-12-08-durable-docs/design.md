## Context

`brainstorm.md` fixes the model (versioned whole-item snapshots) and the product calls. This file records how it is built on the merged packages: `@livespec/contracts` (ids incl. `DocId`, `ChangeId`, `ProjectId`; `Result`/`Async`/`DomainError`; `Clock`, `IdGenerator`, `Logger`, `Tracer`; the `doc.version-created` event), `@livespec/store` (`openStore`, `ModuleMigrations`, `migrateToLatest`, `transact`, `createTestStore`) and the composition root in `apps/web/src/lib/server/composition/` (`tokens.ts`, `wire.ts`, `compose.ts`). `@livespec/forge` is the precedent for package layout (pure `domain/`, `ports.ts`, `store/` Kysely adapter, `services/`, `testing.ts` fakes). No `EventBus` is bound in the app yet; no project or change records exist yet (`project-settings`, change lifecycle come later).

## Goals / Non-Goals

**Goals:** a package `@livespec/durable-docs` with a pure domain (records, delta, validator, renderer, lock rules), a repository port with a Kysely adapter and an in-memory fake that pass one shared contract suite, a `DurableDocs` application service, and its wiring in the composition root.

**Non-Goals:** see `brainstorm.md` (export commit, MCP tools, `spec-init`, UI, change status). Parsing `specs/` back into records and glob validation of `paths` are also out (no matcher exists yet; not in the issue).

## Decisions

### D1. Item identity and kinds

Every item has a stable `DocId` from `IdGenerator` and a kind: `capability`, `requirement`, `product`, `constraints`, `glossary-term`, `decision`. Names (capability name, requirement name, term) are content, not identity, so a rename is a `change` of the same item and its history stays on one id. A requirement holds its `capabilityId`. `product` and `constraints` are one item per project, created by the first write; their lock key is the project and kind (`product` or `constraints`), not the item id, so two concurrent adds conflict (an add when the item exists is `invalid-op`). Alternative (natural keys such as `cap/requirement name`) rejected: a rename would look like remove plus add and lose history and the lock.

### D2. Versions are whole-item snapshots

Table `docs_versions` keeps one row per (item, version) with the full content as canonical JSON, a `removed` flag, the merging `change_id` and `created_at`. Versions start at 1 and increase by 1 per item. The living docs are the latest version of each item that is not removed. Content is decoded at the repository boundary by hand-written decoders per kind (no new dependency); a row that fails to decode is a defect and throws. Single-line fields (names, titles, terms, WHEN/THEN lines) reject line breaks so they cannot break the rendered structure. A decision's successor is held as the successor's `DocId`, not its number, so a delta can supersede an existing decision by a pending one; the renderer resolves it to the number.

### D3. Draft delta: one operation per item per change

`docs_delta_ops` holds at most one op per (change, item): `add` (new item, `baseVersion` null), `change` or `remove` (with `baseVersion` = the living version when the change first wrote that item). A later write to the same item replaces the op's content and keeps the first `baseVersion`; a `change` on an item added by the same delta stays an `add`; a `remove` of an item added by the same delta deletes the op; a `change` or `remove` of an item the delta already removes is `invalid-op`. Op content is `StoredContent` (plan Contracts): a requirement's `position` is assigned at its first write (`max + 1` for an add, copied from the living item for a change) and stored; a decision `change` keeps the living number, a pending decision add stores no number. Removing an own-added capability also drops the change's own ops on that capability's requirements. A remove of a requirement whose capability the delta removes is `invalid-op`. Each op also stores `seq` (write order) so applying and previewing are deterministic.

### D4. Ordering and numbering

Requirements and scenarios keep an explicit order: a requirement has a `position` within its capability; a new requirement goes after the last living or pending one (`max + 1`); scenarios are an array. Positions of other changes' pending requirements may collide; ties sort by id, which stays deterministic. In particular, two changes that each add a requirement to one capability can get equal positions and then sort by id. Decision numbers are assigned by `applyDelta` (`max + 1` in op `seq` order), so preview and apply give the same numbers against the same living docs. Rendering sorts capabilities and glossary terms by code-point order of their name, decisions by number, requirements by `position` then id.

### D5. Rendering format

The renderer is a pure function `render(docs): RenderedFile[]` (`{ path, content }`, sorted by path). Layout follows pi-livespec `spec-formats`: `specs/<capability>/spec.md` (front matter `paths` only when non-empty, `# <name> Specification`, `## Purpose`, `## Requirements`, `### Requirement:`, `#### Scenario:` with `- **WHEN**` / `- **THEN**` lines), `specs/product.md`, `specs/constraints.md`, `specs/glossary.md` (`- **Term**: definition`), `specs/decisions/NNNN-<slug>.md` (front matter `status`, `superseded_by` when superseded). Free text is written as stored. All input text has CRLF normalised to LF on write; each file ends with exactly one `\n`; no timestamps, ids or environment values appear in the output. The exact templates are fixed in plan.md Contracts (`Rendered file formats`), which is normative for the renderer and its fixtures.

### D6. Validator

A pure function `validate(docs): ValidationIssue[]` (all `severity: "error"`, sorted by path then code) runs on the living docs or on the living docs with a delta applied. Rules: requirement text contains `SHALL` or `MUST` (whole word, case-sensitive); at least one scenario; each scenario has at least one WHEN and one THEN line; no empty names; unique capability names per project, requirement names per capability, glossary terms per project (case-insensitive), decision numbers; non-empty glossary definition; a superseded decision names an existing other decision. More than one product or constraints item is also an error. A delta write passes the `invalid-op` checks before the lock check and is accepted even when the result is invalid (drafts are written step by step); `applyOnMerge` refuses invalid results.

### D7. Lock rules (pure)

A lock is `(projectId, key, scope, capabilityId, changeId)`, scope `item` or `capability`; `capabilityId` is set for requirement and capability-header locks so a whole-capability check finds locks on requirements that are still pending adds of another change. An empty delta applied on merge still releases the change's locks. Keys per write:

| Write | Locks |
|---|---|
| add/change/remove requirement | requirement item |
| add requirement | the new requirement only |
| change capability purpose or paths | capability header item |
| change capability name, remove capability | the whole capability (`scope: capability`) |
| glossary term, decision | that item |
| product, constraints (add, change) | the project's product or constraints key |

A whole-capability lock conflicts with any lock of another change on the capability header or any requirement of it, and the reverse. A function `lockHolder(held, wanted, changeId)` returns the holder or nothing; it needs no docs because the lock carries its capability. All checks (decode, existence, locks) run before the first write of the transaction, because a refusal is returned as a value and the transaction commits. In `lock` mode a write takes its locks in the same transaction as the op; a conflict returns `spec-locked` with `details.holder` and the message `spec item locked by <change>`. A change re-taking its own lock is a no-op. In `detect` mode no lock row is written.

### D8. Concurrency mode through a port

`SpecConcurrencySource.mode(projectId): Promise<"lock" | "detect">`. `fixedSpecConcurrency(mode)` is the adapter bound in the composition root with `lock` until `project-settings` provides the real source. The mode is read at each write and at apply.

### D9. Transactions through the repository port

`DocsRepository.transaction(work)` runs `work(tx)` atomically; `DocsTx` exposes the reads and writes the service needs (living items of a project, item versions, delta ops and locks of a change, locks of a project, insert/replace/delete op, insert lock, insert version, clear change). The Kysely adapter uses `transact` (immediate transaction, so concurrent writers serialise and the lock check cannot race). The in-memory fake serialises transactions with a promise chain and works on a copy it commits only on success. The domain stays free of Kysely; the service owns the rules.

### D10. Service and events

`DurableDocs` methods: `living`, `preview`, `history`, `delta`, `locks`, `writeDelta`, `validate`, `render`, `conflicts`, `applyOnMerge`, `discard`. `history` is scoped by project (`not-found` for another project's item). Write inputs are validated as shape at the trust boundary (`invalid-op`: unknown kind or op, wrong field type, change or remove of an item that does not exist in the project or was removed, a requirement whose capability exists neither in the project nor in the delta or is removed by the delta, removal of a decision, product or constraints, add of product or constraints when the project or the delta has one, line break in a single-line field, write to an item the delta already removes). `applyOnMerge` checks conflicts (any mode), then validity, then writes the new versions, deletes the change's ops and locks and returns the `doc.version-created` events (ids from `IdGenerator`, `occurredAt` from `Clock`) for the caller to publish, since no `EventBus` is wired. `discard` deletes ops and locks (abandon). Failures are `Result` values with codes `spec-locked`, `spec-conflict`, `invalid-op`, `invalid-docs`, `not-found`. Each public method runs in a `Tracer` span; refusals and applies are logged at `info` with project, change and item ids.

### D10b. Capability removal cascades

The cascade is not materialised as ops. Writing a capability removal deletes the same change's ops on that capability's requirements and stores on the removal op `requirementBases`: each living requirement id of the capability with its version at that time. `applyDelta` drops every requirement (living or pending) of a removed capability, so preview and apply agree. `findConflicts` reports, for a capability removal, each living requirement of it whose version differs from `requirementBases` or that is absent from it (base 0). Apply writes a removed version for each living requirement of the capability at apply time. Later requirement writes targeting the removed capability are `invalid-op`. The whole-capability lock covers the requirements, so the cascade takes no extra lock. The validator also reports `orphan-requirement` (a requirement whose capability is missing) as a defensive check. Apply writes the cascade's removed versions after the ops, in requirement id order, so event order is deterministic.

### D11. Storage schema

Module `docs`, migration `202612080100_docs_create_tables`. The name must sort after every migration already on `main` (`store`, `forge`, `projects` `202612080000_projects_create_tables`), because the migrator refuses a database whose executed migrations are not a prefix of the sorted list. It was renamed from `202612070200_…` while merging `main` into the PR. Tables: `docs_items (id pk, project_id, kind, created_at)`, `docs_versions (item_id fk, version, content, removed, change_id, created_at; pk (item_id, version))`, `docs_delta_ops (change_id, item_id, project_id, kind, op, base_version, content, seq; pk (change_id, item_id))`, `docs_locks (project_id, lock_key, scope, capability_id, change_id; pk (project_id, lock_key, scope))` where `lock_key` is the item id or `product`/`constraints`; `docs_delta_ops` also has `requirement_bases text` (JSON, capability removals only). `docs_items` rows for pending adds are written at apply, so an abandoned add leaves nothing.

## Risks / Trade-offs

- [Lock taken on first write and held until merge or abandon, even if the op is later deleted] → matches the design text; `discard` and `applyOnMerge` always release; a stale lock is visible through the lock query for the UI later.
- [Decision numbers change between preview and merge when another change merges a decision first] → the PR export shows the provisional number; the new render on the next push corrects it; documented in the spec.
- [Whole-snapshot storage duplicates text] → specs are small; acceptable.
- [No `EventBus` in the app yet] → events are returned to the caller; wiring publication is the change lifecycle's job.
- [Repository fake diverging from SQLite] → one shared contract suite runs against both.

## Migration Plan

Additive: new tables via a new migration; no existing data changes. Rollback is reverting the code; the extra tables are harmless.

## Open Questions

None.
