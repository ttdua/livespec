## Why

When the user answers a request, the answer is stored first and handed on afterwards. If the app stops in between, or a step fails, the asking session never hears the answer, or a stuck unit stays stuck although the user said `continue`. The user cannot repair it: an answered request refuses a second answer. The durability rules decided in #165 (`docs/design/workbench/30-platform.md` §7, R4 and R7) forbid both losses; the code predates them. Source: #239, which includes #240.

## What Changes

**Inputs of a request (answer, Request changes, discussion message)**
- From: enqueued after the command commits; a crash loses them and a failure is only logged.
- To: committed with the command as an outbox effect, retried until the Input is stored once, and reported when the retries run out.
- Reason: R4, the workflow waits for these Inputs.
- Impact: non-breaking. The Input reaches the queue shortly after the command returns instead of before it.

**Answers and withdrawals `units` waits for (Stuck requests, amendments)**
- From: applied only by the in-memory event handler.
- To: also applied at app start, and by a retried effect after a failed handler.
- Reason: R7, a required reaction needs a recovery.
- Impact: non-breaking. Answers lost before the upgrade are applied at the first start after it.

**Session pool, needed by the first point**
- From: enqueueing waits until a running agent has taken the Input; a delivery scheduled before a stored session is resumed spends its effort decision on an agent that is not there.
- To: a caller can enqueue without waiting for the agent; nothing is delivered to a session before it is resumed or launched.
- Reason: otherwise one hung agent stops every outbox effect of the app, and an answer replayed at start loses its effort change. Both were reproduced with throwaway tests.
- Impact: non-breaking; existing callers keep waiting.

Clearing the answer draft stays best-effort (R6).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `requests`: Inputs are committed with the command and retried (Answering a request, Request changes and rounds, Discussion does not answer, Inputs reach the asker).
- `units-and-evidence`: adds the recovery of missed answers and withdrawals.
- `session-pool`: adds enqueueing without waiting for the agent, and no delivery before a session is resumed. Two scenarios of Input delivery through the pool now name the effects run.
- `composition-root`: adds the wiring of both effect handlers and the order of the recovery at start. One scenario of Composition root now names the dispatcher run.

## Impact

- Code: `packages/requests`, `packages/units`, `packages/session-pool` (`enqueue.ts`, `delivery.ts`), `apps/web/src/lib/server/composition`.
- Package APIs: additions only, except that `UnitsServiceDeps` requires a new `answers` port.
- No new dependency, schema or migration.
- Docs: the two rows of `docs/design/workbench/30-platform.md` §7 move to "follows".
- Order: #246 is merged and this branch is based on it. `ui-timelines` (#56) also edits `enqueue.ts` and `delivery.ts`; the later branch rebases.
- Spec overlap: `ui-timelines` also modifies "Input delivery through the pool", and `orchestrator-forge-routing` also modifies "Composition root". A `MODIFIED` block replaces the whole requirement, so whichever change archives later copies the block again from the main spec first. This change alters only the three scenarios named above.
- An Input without a trigger is stored in the asker's queue but wakes an idle session only once #56 is merged, as today.
- Not covered: #306 (a unit stuck again after its request was answered) and #315 (an asker replaced before the answer, or between the answer and its effect).
