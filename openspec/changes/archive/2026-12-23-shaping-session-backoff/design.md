## Context

`createShapingSessions` (`packages/session-pool/src/server/shaping-sessions.ts`) runs `ensure` and `close` one at a time per Shaping. Without a live session, `openNext` checks the failure cap, reads the source and opens or replaces. The composition root (`wire-shaping-sessions.ts`) calls `ensure` on activation, added sources and `session.ended`, and with `retry` at app start.

The pool stores each session's `generation`, `createdAt` and `endedAt`, and already has a `PoolTimers` port with a runtime adapter (`systemTimers`) and a manual fake (`manualTimers`).

## Goals / Non-Goals

**Goals:** a pure rule that decides between opening, waiting and refusing; at most one waiting replacement per Shaping; nothing left running after dispose.

**Non-Goals:** a stored timer, a setting for the limits, use by other session roles.

## Decisions

**D1. The rule is a pure domain function.** `planReplacement(past, now)` in `packages/session-pool/src/domain/replacement-budget.ts` answers `open`, `wait` with the milliseconds left, or `spent` with the count and the window of the limit that was reached. It gets the Shaping sessions of one Shaping and the current instant. It names no Shaping, so another role can use it later. Putting the arithmetic inside `openNext` was rejected: every edge would then need a session pool to test.

**D2. What counts.** A replacement is a stored session of generation 2 or higher. It counts toward a window while its `createdAt` is less than the window before now; one exactly as old as the window no longer counts. The budget is a list of two limits, 5 in 30 minutes and 20 in 24 hours, checked in that order; the first one reached gives `spent`. The number in the 30-minute window picks the delay: 0 → 10 s, 1 → 30 s, 2 to 4 → 90 s. The pool deletes no session, so 24 hours of rows are there. The rule does not look at why the previous session ended, so a session opened after a deliberate close and an added source is held to the same limits.

**D3. The delay runs from `endedAt` of the latest session.** An elapsed delay opens at once. A missing `endedAt` falls back to `createdAt`. The wait never exceeds the chosen delay, so a clock set back cannot stretch it.

**D4. Order of checks in `openNext`.** With `retry`, none. Otherwise the failure cap, then the rule, then the source read. The cap stays first so its log and count do not change. A waiting or refused ensure does not read the source, because nothing would receive it: the next session reads all sources when it opens.

**D5. Every `ensure` decides afresh.** Once it has read the Shaping's sessions it cancels the waiting replacement, then opens, arms a new one for the time left, or refuses. This gives at most one timer per Shaping without comparing timers, and an ensure whose read fails leaves the waiting replacement in place. When the timer fires it calls `ensure` without `retry`, so the live check, the cap and the budget are evaluated again.

**D6. Waiting timers are their own unit.** `createDelayedRuns(timers)` in `packages/session-pool/src/server/delayed-runs.ts` holds one armed run per key, with `arm`, `cancel` and `dispose`. After `dispose` it arms nothing, so an `ensure` still in flight leaves no timer. `createShapingSessions` keeps only the ordering of the steps.

**D7. `ShapingSessions` gains `dispose()`, and its deps gain `clock` and `timers`** (both public). The composition root calls `dispose()` where it releases the event subscriptions. `close` cancels the waiting replacement inside the Shaping's serial chain, after any ensure before it. A timer that fires while a close is queued runs its `ensure` after the close, where the source answers nothing for a Shaping that is no longer active. An ensure that runs after the close may still arm a timer; it opens nothing for the same reason.

**D8. Failures of a timed ensure are logged** as `shaping session replacement failed` with the Shaping id and the error name. No event handler is there to do it. It is not tried again by itself, the same as a failing event handler today.

**D9. `AppAdapters.shapingSessionTimers` is an optional adapter;** absent means `systemTimers`. Composition tests use a clock that stands still, so real timers would make them wait 10 real seconds and then wait again. The pool's own timers are left alone, so ticking them in a test cannot trigger unrelated work.

## Risks / Trade-offs

- [An agent that works about 70 minutes or more before each exit never reaches the daily limit] → accepted: at most 20 replacements a day, each after more than an hour of work. The limits are constants in one list.
- [A Shaping with 20 passing exits in a day stops] → accepted; an added source once the limit allows it, or an app start, opens it again.
- [The try at app start uses budget] → accepted; it can only make the stop come earlier.
- [A pending session waiting for a slot counts from its creation] → accepted; it spreads replacements out further.
- [The owner sees a spent budget only in the log] → the Shaping dialog of #56 is the place to show it. Its manual action must call `ensure` with `retry`, or the delay and the budget would hold it back.
- [Timers are lost on a crash or restart] → app start ensures every active Shaping.
- [The start pass runs before the pool recovers its sessions, so a stored session that then fails to resume counted as live, and its replacement gets no retry] → accepted: the bound on replacements holds and the refusal is logged. Closing the gap needs a signal from the pool that a resume failed, which changes a public contract; tracked in #327.
