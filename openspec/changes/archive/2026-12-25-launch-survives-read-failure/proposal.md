## Why

When trying a waiting launch throws before a slot is held, for example because the project settings cannot be read once, the session pool forgets the launch. The session stays `pending`, no later change starts it, and only a restart of the app helps. A waiting wake is forgotten the same way, so a stored Input stays queued. Since #368 a launch that already has a decision reads the settings and the offered models again before it uses it, so more launches can hit this.

## What Changes

**Attempt that throws**
- From: the request is removed from the waiting requests; the log names the session and the kind.
- To: the request keeps waiting and is tried again at the next scheduler run; the log also names the error.
- Reason: one failed read must not stop a session until the next restart.
- Impact: non-breaking; waiting launches and wakes of the session pool.

Unchanged: a launch that fails after its slot was taken ends as `failed`, a stopped session is not tried, and nothing retries on a timer. A delivery that reports its failure instead of throwing still ends the wake, as today (see design.md).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `session-pool`: adds the requirements "Failed attempt keeps the request", "Failed attempts do not loop" and "Launch failure after its slot is final". No existing requirement changes.

## Impact

- Code: `packages/session-pool/src/server/scheduler.ts`.
- Tests: `packages/session-pool/tests/server/`.
- No change of API, stored data, dependencies or user interface. No user journey is added: the scenarios need a read that fails, which a user cannot cause from the interface.
