## Context

The scheduler (`packages/session-pool/src/server/scheduler.ts`) keeps waiting requests in memory. `serve` calls the server of a request and turns a throw into the outcome `dropped`; `pass` deletes every request whose outcome is not `waiting`. Later events only call `run()`. A launch is added by `requestLaunch` when a session is opened, reopened or recovered, so a dropped one is not added again.

A launch can throw out of its server only before the slot is held: `launchSession` catches everything after `slots.acquire` and ends the session as `failed`.

## Goals / Non-Goals

**Goals:**
- A throw keeps the request, for both kinds, with one rule.
- No attempt is caused by the failure itself.

**Non-Goals:**
- A retry timer, a limit on attempts, or a quieter log for repeated failures.
- Failures the delivery reports instead of throwing, see Risks.
- A change to how a run whose order read fails is handled ("Failed pass does not stop later ones").

## Decisions

**D1. A throw is the outcome `waiting`.** `serve` returns `waiting` instead of `dropped`. Nothing else in the scheduler changes: `pass` already tries each request once and keeps a waiting one. Catching in `serveLaunch` instead was refused, because it would leave wakes with the same fault and duplicate the handling.

**D2. The existing loop rule bounds the attempts.** `loop` makes another pass only when a request was finished (`served` or `dropped`) or `run()` was called meanwhile. `waiting` is neither, so a lasting failure ends the run. When another request is finished in the same run, the failed one is tried again in the next pass, like any request that waits. Skipping it there was refused: it would need state across passes, and the number of passes is already bounded by the finished requests.

**D3. The log gets the error name.** The warning `scheduled request failed` carries `sessionId`, `kind` and `error: errorName(error)`, as the other warnings of the package do. The message is left out because it can hold secrets.

## Risks / Trade-offs

- [A request that always fails logs one warning per attempt] → Accepted: the failure stays visible, and attempts only follow events. The session can be stopped.
- [Without any event the request waits] → Accepted in the brainstorm; every turn end, freed slot and settings change runs the scheduler.
- [A wake is tried again after an Input was handed over] → It cannot deliver twice: the delivery takes only `queued` Inputs, reports its own store and port errors as results instead of throwing, and `serveWake` releases the slot when nothing was delivered.
- [A store or port failure inside the Input delivery is returned as a result, so `serveWake` finishes the wake and the Input stays queued until another delivery is scheduled; a read that throws in `scheduleDelivery` never adds the wake] → Existing behaviour, left open. Retrying blindly is unsafe: when recording a delivery fails after the agent took the Input, a retry would hand it over twice. Tracked in #418.
- [A launch whose first state change after the slot cannot be stored, and whose end as `failed` cannot be stored either, stays `pending` until a restart] → Existing behaviour, tracked in #418.
- [The warnings about a left-out agent or a missing sandbox are marked as given before they are stored, so one whose storing throws is not repeated, although "Session decision" asks for it] → Tracked in #418; the launch itself now goes on.
