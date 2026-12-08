## Why

`traced` and `publishAfterCommit` are copied verbatim into `projects`, `inputs` and `model-pools` (three copies of `traced`, two of `publishAfterCommit`, one test). A fix to one copy does not reach the others, and every new module that publishes events after `transact` copies the pair again (issue #88). One shared, tested implementation removes the drift.

## What Changes

**`@livespec/contracts` entries**
- From: four entries (root, `fakes`, `testing`, `system`).
- To: a fifth entry `@livespec/contracts/app` exporting exactly `traced` and `publishAfterCommit`, not re-exported from the root.
- Reason: application helpers built only on the package's ports; a separate entry keeps them out of the root that `domain/` code imports.
- Impact: non-breaking; additive public API.

**Module copies**
- `packages/projects/src/server/{traced,publish}.ts`, `packages/inputs/src/server/{traced,publish}.ts` and `packages/model-pools/src/server/traced.ts` are deleted; their callers import from `@livespec/contracts/app`.
- `packages/projects/src/server/publish.test.ts` moves into the contracts package with the new tests.
- Behaviour and signatures are unchanged.

The `domain-contracts` Purpose line gains "application helpers built on those ports" when the change is synced.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `domain-contracts`: "Contracts package" lists the fifth `app` entry; "No runtime dependency" adds `app` to the entries that must not reach `bun:test`; new requirements specify the `app` entry, `traced` and `publishAfterCommit`.

## Impact

- Code: `packages/contracts` (new `src/app/`, `package.json` exports), `packages/projects`, `packages/inputs`, `packages/model-pools` (imports, deleted copies), `tests/repo/contracts-guard.test.ts` and `tests/repo/contracts-entries.test.ts`.
- APIs: new public entry `@livespec/contracts/app`.
- Dependencies: none added; all three modules already depend on `@livespec/contracts`.
