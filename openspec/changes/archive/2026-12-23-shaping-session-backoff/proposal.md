## Why

A Shaping session that fails or exits while its Shaping is active is replaced at once. The failure cap counts only failures without a finished turn, so an agent that finishes one turn and then exits is replaced every time, without end. Each replacement runs a new turn, which costs tokens and a slot. This was found in the whole-branch review of `shaping-session` and is tracked in #219. A delay and a budget stop an agent that keeps exiting and still let a short outage pass.

## What Changes

**Replacing a Shaping session**
- From: the next generation opens as soon as the previous session has failed or exited.
- To: it opens 10 seconds after the previous session ended, 30 seconds for the second replacement in 30 minutes, and 90 seconds for every later one.
- Reason: an outage gets time to pass, and a crash loop is slowed.
- Impact: non-breaking; a Shaping whose session exits waits at least 10 seconds for the next one.

**Replacement budget**
- From: only failures in a row without a finished turn are limited, to three.
- To: a Shaping also gets at most 5 replacements in 30 minutes and 20 in 24 hours, whatever their turns. Beyond that nothing opens or is scheduled, and one error with the Shaping id, the count and the window is logged per refused attempt. An added source opens a session again once both limits allow it.
- Reason: a session that finishes a turn and then exits escapes the failure cap; one that works five minutes or more before each exit would also escape the 30-minute limit alone.
- Impact: non-breaking; the failure cap is unchanged.

**App start**
- From: a start passes the failure cap.
- To: a start passes the failure cap, the delay and the budget, and opens one session at once for a Shaping without a live stored session. When a stored session was idle or running but cannot be resumed, its replacement follows the normal rules (#327). One that was still starting is failed and succeeded at once by the pool, past the limits, as before.
- Reason: a restart stays the owner's way to try again.
- Impact: non-breaking.

**Waiting replacements**
- New: approving or declining the Shaping, and stopping the app, cancel a replacement that is waiting.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `session-pool`: *Ensuring a Shaping session* opens a later generation only when the new delay and budget allow it; new requirements for the delay, the budget, the retry and the cancelling of a waiting replacement.
- `composition-root`: *Shaping sessions wiring* replaces an exited session after the delay and cancels waiting replacements on dispose.

## Impact

- `packages/session-pool`: a new domain rule, `createShapingSessions` takes a clock and timers, and `ShapingSessions` gains `dispose`.
- `apps/web/src/lib/server/composition`: `wire-shaping-sessions.ts` and an optional timers adapter in `wire.ts`.
- No migration, dependency, setting or UI change.
- Out of scope: the manual "open a new session" action (#56) and main sessions of changes.
