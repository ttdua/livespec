## Why

Three commands write their Stuck or amendment request before or after their own transaction, on the same store. After a crash or a refusal, a change or unit can wait for the user with no request to answer, or a request can sit in "waiting for you" that belongs to nothing. Rule R3 of `docs/design/workbench/30-platform.md` §7 forbids this and lists these places as "to fix (#246)". Fixing them now also gives #303 (`reviews`) the function it needs.

## What Changes

**Return past the change-iterations cap**
- From: the `stuck-raised` row commits, then the Stuck request is opened.
- To: the row and the request commit together or not at all.
- Reason: after a crash the change showed the cap reached with no request.
- Impact: non-breaking; same result and request.

**Finish that uses the last fix round**
- From: the receipt commits, then the request is opened, then its id is stored; a failure to open it is only logged.
- To: the receipt, the request and its id commit together. When the request cannot be opened the finish fails and records nothing, and it can be repeated.
- Reason: a stuck unit must always have its request.
- Impact: non-breaking; the plan version rises once instead of twice.

**Requesting an amendment**
- From: the request is opened before the amendment is decided and stored.
- To: the amendment is checked first, then both are written together.
- Reason: a refused amendment left an orphan request.
- Impact: non-breaking; the `amendment-request-orphaned` log goes.

**Start or finish refused with `unit-stuck`**
- From: a missing Stuck request is raised in two writes, unspecified.
- To: raised with its id in one write, and specified. It is the path for a unit that became stuck after a green last round, for example because a finding was opened on it.
- Impact: non-breaking.

**Requests package**
- New operations that open a request inside a caller's transaction.
- The service's `raiseIterationStuck`, which opened its own transaction, is removed; its only caller moves to the new operation.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `requests`: adds opening a request inside a caller's transaction; "Evidence must resolve" and "Gate and Stuck queries for changes" change accordingly.
- `change-lifecycle`: "Change iterations cap" requires the row and the request to commit together.
- `units-and-evidence`: "Unit amendments", "Fix-loop budget" and "Units changed event" require one write, and state the raise on a `unit-stuck` refusal; "Attempt events" now forbids only `unit.attempt-finished` on a refused finish, because that raise publishes.

## Impact

- Code: `packages/requests`, `packages/changes`, `packages/units` (ports, commands, fakes) and the adapters in `apps/web/src/lib/server/composition/`.
- Docs: the §7 rules and table in `docs/design/workbench/30-platform.md`.
- No schema, migration, dependency, remote function or screen changes. No user journey is added, because no user-facing scenario changes.
- Follow-up: #303 uses the new operation in `reviews`.
