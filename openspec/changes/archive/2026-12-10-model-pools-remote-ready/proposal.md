## Why

Pool edits, decider scoring (`applyScoring`) and cache-loss reports (`reportCacheLoss`) publish nothing, so a pools screen cannot follow changes the decider makes in the background and would show stale tiers and scores. `ui-settings-pools` (#58) needs a live signal first (`30-platform.md` §1b).

## What Changes

- Every successful pool mutation publishes the app event `pools.changed { scope, agentId?, modelId? }` after the write is stored.
- A refused or no-op mutation publishes nothing; a failing bus never fails the mutation.
- The model pools service takes the `EventBus` and `IdGenerator` ports; the composition root passes them.
- Offered efforts stay derived from `listModels()`; no change.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `model-pools`: adds the requirement "Pool change events" and adds `pools.changed` publishing to the pool commands; existing requirements keep their text.

## Impact

- `packages/model-pools/src/server` (service, three pool modules, tests) and `apps/web/src/lib/server/composition/wire.ts`.
- No new dependency, no schema change; `pools.changed` already exists in the app event catalog.
- Unblocks `ui-settings-pools` #58.
