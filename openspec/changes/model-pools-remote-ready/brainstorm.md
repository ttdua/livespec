## Design Summary

Issue ttdua/livespec#108 is settled; the brainstorm confirms it and adds no new scope. Every successful pool mutation of the model pools service publishes one app event `pools.changed { scope, agentId?, modelId? }` after the change is stored, so a pools screen (`ui-settings-pools`, #58) can follow changes made by the decider in the background (`applyScoring`, `reportCacheLoss`) as well as by the user.

Existing requirements involved (capability `model-pools`): "Orchestrator pool", "Worker agents", "Agent start check and model discovery", "User edits of a model", "Trait and score sources", "Offered efforts", "Traced pool commands". The change adds one requirement ("Pool change events") and leaves the others as they are. "Offered efforts" already holds: `listModels()` returns every model with its thinking levels and efforts are derived from them, so nothing changes there.

What is published, by command:

| Command | When it publishes | Payload |
|---|---|---|
| `addOrchestratorModel` | model added | `scope: orchestrator`, `modelId` |
| `removeOrchestratorModel` | a model was actually removed | `scope: orchestrator`, `modelId` |
| `addAgent`, `editAgent` | agent stored | `scope: worker`, `agentId` |
| `checkAgent` | the check result was stored (success or failed probe) | `scope: worker`, `agentId` |
| `editModel`, `applyScoring`, `reportCacheLoss` | model saved | `scope: worker`, `agentId`, `modelId` |

A refused command (validation, duplicate, not found, unknown model) publishes nothing. A removal of a model that is not in the pool, and a check of an agent that vanished meanwhile, change nothing and publish nothing.

## Alternatives Considered

### Alternative A: Publish inside each pool module
- **Approach**: Each of the three pool modules receives the bus and an id generator and publishes after its own write.
- **Pros**: Matches how `projects` publishes; the payload is known where the change is made; no new layer.
- **Cons**: Three modules repeat the "build event, publish after commit" step.
- **Why not chosen**: Chosen as the agreed approach, with one small shared helper to build and publish the event.

### Alternative B: Decorate the service
- **Approach**: Wrap `ModelPools` in a decorator that publishes after each call returns `ok`.
- **Pros**: Pool modules stay unchanged.
- **Cons**: The decorator must rebuild the payload from arguments and results; `checkAgent` and no-op removals cannot be told apart from the outside; callers that use the inner service skip it.
- **Why not chosen**: Loses the knowledge of whether anything changed.

### Alternative C: Subscribe to the repository
- **Approach**: Repository emits change notifications that the service forwards.
- **Pros**: Catches every write.
- **Cons**: Widens the repository port and both repositories and their contract tests for no gain.
- **Why not chosen**: Over-engineered for the scope.

## Agreed Approach

Alternative A. The service takes the `EventBus` and `IdGenerator` ports it needs, publishes after the serial write completes through `publishAfterCommit`, so a failing bus or handler is logged and never fails the mutation. Tests use `InMemoryEventBus` and the fake id generator from `domain-contracts`.

## Key Decisions

- Event name and payload come from the existing app catalog entry `pools.changed`; the catalog does not change.
- The event is published after the write and outside the serial chain's critical section where possible, and never throws into the caller.
- A mutation that stores nothing (no-op removal, vanished agent) publishes nothing; an edit with unchanged values is stored and publishes.
- `checkAgent` publishes with `scope: worker` and the agent id, because it stores the check result and may rediscover models.

## Open Questions

None. The issue lists none.
