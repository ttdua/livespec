## Why

The Specs entry of the project navigation still shows a placeholder, so the user cannot read the project's durable docs or see which changes are editing which item. The durable-docs records, locks and open deltas already exist and are remote-ready, so the view can now be built at a fixed request cost.

## What Changes

- Replace the Specs placeholder at `/projects/<id>/specs` with the Specs view: capabilities (requirement count, badges), product, constraints, a searchable glossary and decisions with status.
- Add six dialog kinds (capability, requirement, product, constraints, glossary term, decision), each with its main panel, related groups and change history loaded on demand.
- Show "Being changed by <change>" badges from the project's locks and open deltas, named by change name.
- Add `getSpecs(projectId)` (one `query` built from `living`, `locks`, `openDeltas` and the project's change names), `watchSpecs(projectId)` (one `query.live` yielding a docs version on `doc.delta-changed`, `doc.locks-changed` and `doc.version-created`) and a history read for the dialogs.
- Add a batch history read to `durable-docs` so a capability's history includes its requirements in one store query.
- Add a dev fixture command that seeds durable docs and a started change, and one user journey per user scenario of the new spec, with the recorded cache.

**Capability history**
- From: `durable-docs` offers only a single-item `history(projectId, itemId)`.
- To: it also offers `histories(projectId, itemIds)`, reading the versions of several items in one store query.
- Reason: a capability's history lists its requirements' versions without one call per requirement (`30-platform.md` §1b).
- Impact: non-breaking addition to the `DurableDocs` service and `DocsTx` port; both repositories implement it.

## Capabilities

### New Capabilities
- `ui-specs-view`: the Specs view of the durable docs: sections per doc kind, glossary search, item dialogs with history, "being changed by" badges, live updates and its remote functions.

### Modified Capabilities
- `durable-docs`: adds the requirement "Batch history read" (versions of several items in one store query).

## Impact

- `apps/web`: new feature `src/lib/features/specs/` (remote, server, hooks, components, schemas), the Specs route page, dialog kind registration in `routes/dialog-kinds.ts`, dialog item sources bound in the composition root (`wire.ts`), dev fixture seeding command.
- `packages/durable-docs`: `histories` on `DurableDocs`, `DocsTx`, SQLite and in-memory repositories, contract tests.
- Tests: `tests/web/specs/`, Playwright request-count and live checks in `tests/e2e/`, journeys in `tests/journeys/specs-view.journey.ts` with `.e2e/cache/` entries.
- No new dependency, no schema migration.
