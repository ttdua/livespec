## Why

`PacksService.install` takes the pack id from the manifest `name` and ignores the install's source when that pack already exists. A git source naming itself `agent-skills` would become the next, current version of the bundled pack, and new Shapings would pin it. No caller passes an untrusted source yet, but the planned install endpoint will, so the guard must exist first (issue #139).

## What Changes

**Install into an existing pack**
- From: an install whose manifest `name` matches an existing pack adds a version whatever its source.
- To: it is refused with `source-mismatch` when its source differs from the pack's recorded source; nothing is stored.
- Reason: a foreign source must not take over a pack by reusing its name.
- Impact: non-breaking; the only current caller (bundled install) uses the recorded source.

A user who wants a second source for a taken name renames the pack in its manifest; no derived ids are introduced.

## Capabilities

### New Capabilities

### Modified Capabilities
- `workflow-packs`: adds the requirement "Install refuses a different source"; existing requirements are unchanged.

## Impact

- `packages/packs/src/server/install-pack.ts`, `packs-service.ts`: new error code and source comparison.
- `packages/packs/src/domain/`: source equality helper.
- `packages/packs/src/server/packs-service.test.ts`: three new scenarios.
- No schema, dependency or endpoint change.
